import { Fragment } from "react";
import "../index.css";

type Item = { key: string; icon: string; label: string; onClick: () => void; primary?: boolean; active?: boolean; bottom?: boolean; muted?: boolean; separated?: boolean; title?: string };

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
        { key: "add", icon: "+", label: "Aggiungi", onClick: onAdd, primary: true },
        { key: "home", icon: "⌂", label: "Home", onClick: onHome, active: active === "home" },
        { key: "social", icon: "👥", label: "Amici", onClick: onSocial },
        { key: "trash", icon: "🗑", label: "Cestino", onClick: onTrash, title: "Elementi eliminati (ripristinabili per 24 ore)", bottom: true, muted: true },
        { key: "account", icon: "👤", label: "Account", onClick: onAccount, active: active === "account", separated: true },
    ];
    return (
        <nav className="sidebar" aria-label="Navigazione">
            {items.map(it => (
                <Fragment key={it.key}>
                {it.separated && <div className="sidebar-sep" />}
                <button
                    title={it.title ?? it.label}
                    onClick={it.onClick}
                    className={`sidebar-item${it.primary ? " sidebar-primary" : ""}${it.active ? " sidebar-active" : ""}${it.bottom ? " sidebar-bottom" : ""}${it.muted ? " sidebar-muted" : ""} sidebar-k-${it.key}`}
                >
                    <span className="sidebar-icon">{it.icon}</span>
                    <span className="sidebar-label">{it.label}</span>
                </button>
                </Fragment>
            ))}
        </nav>
    );
}
