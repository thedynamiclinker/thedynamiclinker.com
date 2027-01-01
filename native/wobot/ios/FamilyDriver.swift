
// Compiled at the end of FlightDriver.swift to serialize all uses of its
// private device handle. No UI actions or accessibility lookups are involved.
extension FlightDriver {
    private struct FamilyBundle: Decodable {
        let build: String
    }

    func installedFamilyApps() async -> [String: String]? {
        await serial { [self] in
            guard !stopped, let device = link.device, let raw = family_inventory(device) else { return nil }
            defer { rr_string_free(raw) }
            let size = strnlen(raw, 16385)
            guard (2...16384).contains(size),
                  let rows = try? JSONDecoder().decode([String: FamilyBundle].self,
                      from: Data(bytes: raw, count: size)),
                  rows.keys.allSatisfy({ FamilyCatalog.bundleIDs.contains($0) }),
                  rows["org.ld0.wobot"] != nil else { return nil }
            return rows.mapValues { $0.build }
        }
    }

    func upgradeFamilyApp(file: URL, id: String, from: String, to: String, digest: String) async -> Int32 {
        await serial { [self] in
            guard !stopped, let device = link.device else { return 7 }
            return family_upgrade(device, file.path, id, from, to, digest)
        }
    }
}
