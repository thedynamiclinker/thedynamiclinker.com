import UIKit
import UniformTypeIdentifiers

@objc(ShareController)
final class ShareController: UIViewController {
    private let titleLabel = UILabel()
    private let subtitle = UILabel()
    private let done = UIButton(type: .system)
    private var started = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 16/255, green: 29/255, blue: 32/255, alpha: 1)
        let accent = UIColor(red: 168/255, green: 233/255, blue: 198/255, alpha: 1)
        titleLabel.textColor = accent
        titleLabel.font = .preferredFont(forTextStyle: .title2)
        titleLabel.text = "Checking link…"
        subtitle.textColor = .white
        subtitle.font = .preferredFont(forTextStyle: .body)
        for label in [titleLabel, subtitle] {
            label.numberOfLines = 0
            label.textAlignment = .center
            label.adjustsFontForContentSizeCategory = true
        }
        done.configuration = .filled()
        done.configuration?.baseBackgroundColor = accent
        done.configuration?.baseForegroundColor = view.backgroundColor
        done.setTitle("Done", for: .normal)
        done.addTarget(self, action: #selector(finish), for: .touchUpInside)
        let content = UIStackView(arrangedSubviews: [titleLabel, subtitle, done])
        content.axis = .vertical
        content.spacing = 18
        content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(content)
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            content.centerYAnchor.constraint(equalTo: guide.centerYAnchor),
            content.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 28),
            content.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -28),
            done.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)
        ])
        preferredContentSize = CGSize(width: 360, height: 300)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true
        Task {
            if let url = await sharedURL(), Inbox.put(url) {
                titleLabel.text = "Link sent to YTDL"
                subtitle.text = "Open YTDL to choose the format and download."
            } else {
                titleLabel.text = "Couldn’t send this link"
                subtitle.text = "Copy the HTTPS video link and paste it in YTDL."
            }
        }
    }

    private func sharedURL() async -> URL? {
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        for attachment in items.flatMap({ $0.attachments ?? [] }) {
            for type in [UTType.url, .plainText, .text] where attachment.hasItemConformingToTypeIdentifier(type.identifier) {
                let item = try? await attachment.loadItem(forTypeIdentifier: type.identifier, options: nil)
                let text = (item as? URL)?.absoluteString ?? (item as? String) ?? ""
                if let url = Options.firstLink(text) { return url }
            }
        }
        return nil
    }

    @objc private func finish() {
        extensionContext?.completeRequest(returningItems: nil)
    }
}
