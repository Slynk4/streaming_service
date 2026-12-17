import "../index.css"

export default function Header({
    setSearch,
    search,
    films,
    onAdd,
}: {
    setSearch: (v: string) => void,
    search: string,
    films: unknown[],
    onAdd: () => void,
}) {
    return (
        <header className="app-header">
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexShrink: 0 }}>
                <span style={{
                    fontFamily: "'Bebas Neue', sans-serif",
                    fontSize: 26,
                    letterSpacing: ".5em",
                    background: "linear-gradient(135deg,#e8734a,#f5a623)",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                }}>
                    SEP
                </span>
                <span className="header-film-count" style={{
                    fontSize: 12,
                    color: "rgba(255,255,255,.25)",
                    letterSpacing: ".15em",
                    whiteSpace: "nowrap",
                }}>
                    {films.length} film
                </span>
            </div>
            <div style={{ flex: 1 }} />
            <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cerca film…"
                className="header-search"
                style={{
                    width: 240,
                    background: "rgba(255,255,255,.05)",
                    border: "1px solid rgba(255,255,255,.1)",
                    color: "#e6f0ed",
                    borderRadius: 9,
                    padding: "7px 12px",
                    fontFamily: "inherit",
                    fontSize: 14,
                    outline: "none",
                    boxSizing: "border-box",
                }}
            />
            <button className="header-add" onClick={onAdd} title="Aggiungi film o serie">
                <span className="header-add-plus">+</span>
                <span className="header-add-text">Aggiungi</span>
            </button>
        </header>
    );
}
