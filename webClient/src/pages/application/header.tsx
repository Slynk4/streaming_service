import "../index.css"

export default function Header({
    setModal,
    setSearch,
    search,
    films,
    onLogout,
    onSocial,
    onTrash
}: {
    setModal: any,
    setSearch: any,
    search: string,
    films: any,
    onLogout: () => void,
    onSocial?: () => void,
    onTrash?: () => void
}) {
    return (
        <header style={{
            position: "sticky",
            top: 0,
            zIndex: 20,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            padding: "12px 20px",
            gap: 12,
            background: "rgba(11,15,14,.92)",
            backdropFilter: "blur(12px)",
            borderBottom: "1px solid rgba(255,255,255,.05)",
        }}>

            {/* Brand */}
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexShrink: 0 }}>
                <span style={{
                    fontFamily: "'Bebas Neue', sans-serif",
                    fontSize: 32,
                    letterSpacing: ".5em",
                    background: "linear-gradient(135deg,#e8734a,#f5a623)",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                }}>
                    SEP
                </span>
                <span className="header-film-count" style={{
                    fontFamily: "Inter, sans-serif",
                    fontSize: 12,
                    color: "rgba(255,255,255,.25)",
                    letterSpacing: ".15em",
                    whiteSpace: "nowrap",
                }}>
                    {films.length} film
                </span>
            </div>

            {/* Flex spacer */}
            <div style={{ flex: 1 }} />

            <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cerca film…"
                className="header-search"
                style={{
                    flexShrink: 0,
                    width: 200,
                    background: "rgba(255,255,255,.05)",
                    border: "1px solid rgba(255,255,255,.1)",
                    color: "#e6f0ed",
                    borderRadius: 9,
                    padding: "9px 14px",
                    fontFamily: "inherit",
                    fontSize: 14,
                    outline: "none",
                    boxSizing: "border-box",
                }}
            />

            <button className="btn btn-ghost" style={{ flexShrink: 0 }} onClick={onSocial}>
                👥 Amici
            </button>

            <button className="btn btn-ghost" style={{ flexShrink: 0 }} onClick={onTrash} title="Elementi eliminati (ripristinabili per 24 ore)">
                🗑 Cestino
            </button>

            <button
                className="btn btn-primary"
                style={{ flexShrink: 0 }}
                onClick={() => setModal({ type: "form", film: { durataFilm: "", phath: "" } })}
            >
                <span style={{ fontSize: 18, lineHeight: 1 }}>+</span> Aggiungi
            </button>

            <div className="header-account-section" style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                marginLeft: 8,
                paddingLeft: 12,
                borderLeft: "1px solid rgba(255,255,255,.12)",
            }}>
                <span className="header-account-label" style={{
                    fontSize: 12,
                    color: "rgba(255,255,255,.5)",
                    letterSpacing: ".08em",
                    textTransform: "uppercase",
                }}>
                    Account
                </span>
                <button
                    className="btn"
                    style={{
                        padding: "10px",
                        flexShrink: 0,
                        background: "rgba(255,255,255,.05)",
                        border: "1px solid rgba(255,255,255,.12)",
                        color: "#e6f0ed",
                    }}
                    onClick={onLogout}
                >
                    Logout
                </button>
            </div>

        </header>
    );
}
