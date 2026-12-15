import UIKit

final class InboxViewController: UIViewController {
    func open() {
        let next = MessageViewController()
        navigationController?.pushViewController(next, animated: true)
    }
}

final class MessageViewController: UIViewController {}
