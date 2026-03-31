import "../index.css"

export default function Header({
        setModal, 
        setSearch, 
        search, 
        films
    }: {
        setModal : any, 
        setSearch : any, 
        search: string, 
        films: any
    }) {
    return <header 
                className="sticky top-0 z-20 p-5 flex gap-4" 
                style={{
                    background:"rgba(11,15,14,.92)",
                    backdropFilter:"blur(12px)", 
                    borderBottom:"1px solid rgba(255,255,255,.05)", 
                    alignItems:"center" 
                    }}>
            <h1 
                style={{ 
                    fontFamily:"'Bebas Neue',sans-serif", 
                    fontSize:26, 
                    letterSpacing:".1em", 
                    background:"linear-gradient(135deg,#e8734a,#f5a623)", 
                    WebkitBackgroundClip:"text", 
                    WebkitTextFillColor:"transparent",
                    //marginRight:"auto"
                    }}>
            Cineteca
            <span 
            style={{ 
                fontFamily:"Inter", 
                fontSize:12, color:"rgba(255,255,255,.25)", 
                WebkitTextFillColor:"rgba(255,255,255,.25)", 
                marginLeft:10, 
                letterSpacing:".15em" 
                }}>
                {films.length} film
            </span>

            </h1>
            <input 
                value={search} 
                onChange={e => setSearch(e.target.value)} 
                placeholder="Cerca film…"
                style={{ 
                    width:200, 
                    background:"rgba(255,255,255,.05)", 
                    border:"1px solid rgba(255,255,255,.1)", 
                    color:"#e6f0ed", borderRadius:9, 
                    padding:"9px 14px", 
                    fontFamily:"inherit", 
                    fontSize:14, 
                    outline:"none" 
                }} 
            />
            <button 
                className="btn btn-primary" 
                onClick={() => setModal({ type:"form", film:{ durataFilm:"", phath:"" } })}
            >
                <span style={{ fontSize:18, lineHeight:1 }}>+</span> Aggiungi
            </button>
        </header>
};