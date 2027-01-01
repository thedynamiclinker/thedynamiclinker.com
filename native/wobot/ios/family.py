"""Extend the pinned local-only Wobot after its existing adaptations."""
from pathlib import Path
import shutil
import sys

here = Path(__file__).parent
repo = Path(sys.argv[1])
app = repo / 'iOS/App'


def replace(path, old, new):
    source = path.read_text()
    if source.count(old) != 1:
        raise ValueError(f'{path}: unexpected upstream source around {old!r}')
    path.write_text(source.replace(old, new))


for name in ('FamilyAccess.swift', 'FamilyCatalog.swift', 'FamilyUpdates.swift', 'FamilyTransport.h'):
    shutil.copyfile(here / name, app / name)
shutil.copyfile(here / 'FamilyTransport.rs', repo / 'iOS/Native/FamilyTransport.rs')
replace(app / 'Bridge.h', '#include "Reach.h"', '#include "Reach.h"\n#include "FamilyTransport.h"')
with (app / 'FlightDriver.swift').open('a') as output:
    output.write('\n' + (here / 'FamilyDriver.swift').read_text())
anchor = 'cp "$repo/iOS/Native/Reach.rs" src/Reach.rs'
replace(repo / 'Tools/prepare.sh', anchor, anchor + r"""
cp "$repo/iOS/Native/FamilyTransport.rs" src/FamilyTransport.rs
printf '\n#[path="FamilyTransport.rs"] mod family_transport;\n' >>src/lib.rs""")

view = app / 'LiveView.swift'
# Pairing from App updates must not automatically launch the voice setup
# connection check or start its support download after the sheet closes.
replace(view, '                pendingCheck = paired', '                pendingCheck = paired && sheet != .updates')
replace(view, 'if setup.paired && !completedSetup { pendingCheck = true }',
        'if setup.paired && !completedSetup && !updater.quick && sheet != .updates { pendingCheck = true }')
replace(view, '                pendingCheck = true\n            }',
        '                pendingCheck = sheet != .updates\n            }')

replace(view, 'case settings, help, mind', 'case settings, help, mind, updates')
replace(view, '    @State private var sheet: Panel?', '''    @State private var sheet: Panel?
    @StateObject private var updater = FamilyUpdates()
    private func updates(quick: Bool) {
        guard idle, sheet == nil, !showTest, !reviewDraft else { return }
        pendingCheck = false
        sheet = .updates
        if quick && updater.quick && setup.paired { updater.start() }
    }''')
replace(view, '            .onOpenURL { url in', '''            .onOpenURL { url in
                // A website may open the panel, never supply credentials or start an install.
                if url.absoluteString == "wobot://updates" { updates(quick: false); return }''')
replace(view, '                if guided {\n                    FlightGuide(', '''                if idle {
                    HStack {
                        Button { updates(quick: true) } label: {
                            Label(updater.quick && setup.paired ? "Update All" : "App updates",
                                  systemImage: "arrow.down.circle")
                                .font(.subheadline.weight(.semibold)).frame(minHeight: 44)
                        }
                        .accessibilityIdentifier("wobot.updates")
                        if updater.quick && setup.paired {
                            Button { updates(quick: false) } label: {
                                Image(systemName: "ellipsis.circle").frame(width: 44, height: 44)
                            }.accessibilityLabel("Update settings and results")
                        }
                    }.foregroundStyle(FlightPalette.good)
                }
                if guided {
                    FlightGuide(''')
replace(view, '                case .settings:\n                    SettingsPage(', '''                case .updates:
                    FamilyUpdateView(updater: updater, setup: setup) { sheet = nil }
                case .settings:
                    SettingsPage(''')
replace(view, '    private func pressed(_ action: CallRequest.Action) async {',
        '    private func pressed(_ action: CallRequest.Action) async {\n        guard sheet != .updates else { return }')
# Voice commands and the updater must never share an active developer session.
live = app / 'FlightLive.swift'
replace(live, '        if let fault,fault.awaitsReturn,',
        '        if !FamilyUpdates.presented,let fault,fault.awaitsReturn,')
replace(live, '        let id=UUID(),route=RecoveryTunnel(),control=FlightDriver(),path=initialPath ?? FlightPath()',
        '        guard !FamilyUpdates.active else {return}\n        let id=UUID(),route=RecoveryTunnel(),control=FlightDriver(),path=initialPath ?? FlightPath()')
replace(live, '        guard live.phase == .idle,!setup.busy,!setup.pairing else {return}',
        '        guard !FamilyUpdates.presented,!FamilyUpdates.active,live.phase == .idle,!setup.busy,!setup.pairing else {return}')
replace(live, '            guard SpeechChoice.useMic,live.phase == .idle,',
        '            guard !FamilyUpdates.presented,!FamilyUpdates.active,SpeechChoice.useMic,live.phase == .idle,')
