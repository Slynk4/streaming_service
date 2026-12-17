import "../index.css";

type Item = { key: string; icon: string; label: string; onClick: () => void; primary?: boolean; active?: boolean; bottom?: boolean; title?: string };

export default function Sidebar({
    onHome, onSocial, onTrash, onAdd, onAccount, active,
}: {
    onHome: () => void,
    onSocial: () => void,
    onTrash: () => void,
    onAdd: () => void,
    onAccount: () => void,
    active: "home" | "account",
}) {
    const items: Item[] = [
        { key: "home", icon: "⌂", label: "Home", onClick: onHome, active: active === "home" },
        { key: "social", icon: "👥", label: "Amici", onClick: onSocial },
        { key: "trash", icon: "🗑", label: "Cestino", onClick: onTrash, title: "Elementi eliminati (ripristinabili per 24 ore)" },
        { key: "add", icon: "+", label: "Aggiungi", onClick: onAdd, primary: true },
        { key: "account", icon: "👤", label: "Account", onClick: onAccount, active: active === "account", bottom: true },
    ];
    return (
        <nav className="sidebar" aria-label="Navigazione">
            {items.map(it => (
                <button
                    key={it.key}
                    title={it.title ?? it.label}
                    onClick={it.onClick}
                    className={`sidebar-item${it.primary ? " sidebar-primary" : ""}${it.active ? " sidebar-active" : ""}${it.bottom ? " sidebar-bottom" : ""}`}
                >
                    <span className="sidebar-icon">{it.icon}</span>
                    <span className="sidebar-label">{it.label}</span>
                </button>
            ))}
        </nav>
    );
}
