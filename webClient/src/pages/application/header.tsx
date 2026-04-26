import { useState } from "react";
import "../index.css"

export default function Header({
    setModal,
    setSearch,
    search,
    films,
    onLogout
}: {
    setModal: any,
    setSearch: any,
    search: string,
    films: any,
    onLogout: () => void
}) {
    const [menuOpen, setMenuOpen] = useState(false);

    return (
        <header className="sticky top-0 z-20"
            style={{
                background: "rgba(11,15,14,.92)",
                backdropFilter: "blur(12px)",
                borderBottom: "1px solid rgba(255,255,255,.05)",
            }}
        >
            {/* ── Main bar ── */}
            <div className="flex items-center flex-nowrap gap-3 px-4 py-3">

                {/* Brand */}
                <div className="flex items-baseline gap-2 flex-shrink-0">
                    <span style={{
                        fontFamily: "'Bebas Neue', sans-serif",
                        fontSize: 26,
                        letterSpacing: ".1em",
                        background: "linear-gradient(135deg,#e8734a,#f5a623)",
                        WebkitBackgroundClip: "text",
                        WebkitTextFillColor: "transparent",
                    }}>
                        Cineteca
                    </span>
                    <span className="hidden sm:inline" style={{
                        fontFamily: "Inter, sans-serif",
                        fontSize: 12,
                        color: "rgba(255,255,255,.25)",
                        letterSpacing: ".15em",
                        whiteSpace: "nowrap",
                    }}>
                        {films.length} film
                    </span>
                </div>

                {/* Spacer */}
                <div className="flex-1" />

                {/* Search — shrinks & hides label on xs */}
                <input
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Cerca…"
                    className="hidden sm:block flex-shrink-0"
                    style={{
                        width: 180,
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

                {/* Add button — hidden on small, shown on sm+ */}
                <button
                    className="btn btn-primary hidden sm:inline-flex flex-shrink-0"
                    onClick={() => setModal({ type: "form", film: { durataFilm: "", phath: "" } })}
                >
                    <span style={{ fontSize: 18, lineHeight: 1 }}>+</span>
                    <span className="hidden md:inline">Aggiungi</span>
                </button>

                {/* Account / logout — hidden on small */}
                <div className="hidden sm:flex items-center gap-2.5 ml-2 pl-3"
                    style={{ borderLeft: "1px solid rgba(255,255,255,.12)" }}
                >
                    <span style={{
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

                {/* Hamburger — visible only on mobile */}
                <button
                    className="sm:hidden flex flex-col justify-center items-center gap-1.5 flex-shrink-0 ml-1 p-2 rounded-lg"
                    style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)" }}
                    onClick={() => setMenuOpen(o => !o)}
                    aria-label="Menu"
                >
                    <span className="block w-5 h-px" style={{ background: "#e6f0ed", transition: "all .2s", transform: menuOpen ? "rotate(45deg) translateY(4px)" : "none" }} />
                    <span className="block h-px" style={{ background: "#e6f0ed", width: menuOpen ? 0 : 20, transition: "all .2s" }} />
                    <span className="block w-5 h-px" style={{ background: "#e6f0ed", transition: "all .2s", transform: menuOpen ? "rotate(-45deg) translateY(-4px)" : "none" }} />
                </button>
            </div>

            {/* ── Mobile dropdown ── */}
            {menuOpen && (
                <div className="sm:hidden flex flex-col gap-3 px-4 pb-4 pt-2"
                    style={{ borderTop: "1px solid rgba(255,255,255,.06)" }}
                >
                    <input
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Cerca film…"
                        style={{
                            width: "100%",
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
                    <button
                        className="btn btn-primary w-full justify-center"
                        onClick={() => { setModal({ type: "form", film: { durataFilm: "", phath: "" } }); setMenuOpen(false); }}
                    >
                        <span style={{ fontSize: 18, lineHeight: 1 }}>+</span> Aggiungi film
                    </button>
                    <button
                        className="btn w-full justify-center"
                        style={{
                            background: "rgba(255,255,255,.05)",
                            border: "1px solid rgba(255,255,255,.12)",
                            color: "#e6f0ed",
                            padding: "10px",
                        }}
                        onClick={() => { onLogout(); setMenuOpen(false); }}
                    >
                        Logout
                    </button>
                </div>
            )}
        </header>
    );
}