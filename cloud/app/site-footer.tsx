import { ArrowUpRight, Code2, PawPrint } from "lucide-react";

export default function SiteFooter() {
  return <footer className="site-footer">
    <a className="site-footer-brand" href="/" aria-label="Paw Pulse home"><PawPrint size={32} fill="currentColor"/><span>Paw<span className="brand-light">Pulse</span></span></a>
    <a className="site-footer-repo" href="https://github.com/upenn-embedded/final-project-f26-t13" target="_blank" rel="noreferrer"><Code2 size={21}/><span>GitHub repository</span><ArrowUpRight size={18}/></a>
  </footer>;
}
