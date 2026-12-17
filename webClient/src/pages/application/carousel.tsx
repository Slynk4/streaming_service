import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import "../index.css";

/** Horizontal snap-scrolling row with prev/next arrows. Children are wrapped in fixed-width slots. */
export default function Carousel({ children, label }: { children: ReactNode[]; label: string }) {
    const track = useRef<HTMLDivElement>(null);
    const [canPrev, setCanPrev] = useState(false);
    const [canNext, setCanNext] = useState(false);

    const update = useCallback(() => {
        const el = track.current;
        if (!el) return;
        setCanPrev(el.scrollLeft > 4);
        setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    }, []);

    useEffect(() => {
        const el = track.current;
        if (!el) return;
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, [update, children.length]);

    const scrollBy = (dir: 1 | -1) => {
        const el = track.current;
        if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
    };

    return (
        <div className="carousel" role="region" aria-label={label}>
            {canPrev && (
                <button className="carousel-arrow carousel-prev" onClick={() => scrollBy(-1)} aria-label="Indietro">‹</button>
            )}
            <div className="carousel-track" ref={track} onScroll={update}>
                {children.map((c, i) => (
                    <div className="carousel-item" key={i}>{c}</div>
                ))}
            </div>
            {canNext && (
                <button className="carousel-arrow carousel-next" onClick={() => scrollBy(1)} aria-label="Avanti">›</button>
            )}
        </div>
    );
}
