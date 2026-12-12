import { Github, ArrowUpRight } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useContext, useState, useEffect, type MouseEvent } from "react";
import { ReplayTarget } from "./handoff";

export default function ExperienceHeader() {
  const { pathname } = useLocation();
  const target = useContext(ReplayTarget);
  const [handoff,setHandoff] = useState("");
  useEffect(() => {
    if (!target) return;
    setHandoff(target.get());
    return target.on("change", setHandoff);
  }, [target]);
  const travel = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (pathname !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const anchor = document.getElementById(id);
    if (!anchor) return;
    event.preventDefault();
    if (anchor.classList.contains("story-static-chapter")) {
      anchor.scrollIntoView({ behavior: "instant" });
      return;
    }
    window.scrollTo({ top: anchor.getBoundingClientRect().top + scrollY, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
  return (
    <header className={`sky-header${pathname !== "/" ? " sky-header-solid" : ""}`}>
      <Link className="sky-brand" to="/" onClick={event=>travel(event,"ascent")} aria-label="SkyCell home">
        <svg viewBox="0 0 42 42" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
          <g transform="rotate(30 21 21)">
            <path d="M28 4a18 18 0 1 0 0 34M33 7a18 18 0 0 1 0 28" strokeWidth="1.7" />
            <path d="M20 10a11 11 0 0 0 0 22M24 10.35a11 11 0 0 1 0 21.3" strokeWidth="2.3" />
            <circle cx="21" cy="21" r="4.5" fill="currentColor" stroke="none" />
          </g>
        </svg>
        <span>SkyCell</span>
      </Link>
      <nav aria-label="Main navigation">
        <Link to="/#ascent" onClick={event => travel(event, "ascent")}>Flight</Link>
        <Link to="/#hardware" onClick={event => travel(event, "hardware")}>Payload</Link>
        <Link to="/development" className="log-nav">Build log</Link>
      </nav>
      <div className="sky-actions">
        {pathname==="/dashboard"
          ? <Link className="nav-replay" to={handoff.startsWith("/?phase=") ? handoff : "/#flight-archive"}>Story<ArrowUpRight size={16} strokeWidth={1.65} /></Link>
          : <Link className="nav-replay" to={handoff.startsWith("/dashboard?") ? handoff : "/dashboard"}>Replay<ArrowUpRight size={16} strokeWidth={1.65} /></Link>}
        <a
          className="sky-header-github"
          href="https://github.com/sharonbasovich/skycell"
          target="_blank"
          rel="noreferrer"
          aria-label="SkyCell on GitHub"
        >
          <Github aria-hidden="true" size={19} />
        </a>
      </div>
    </header>
  );
}
