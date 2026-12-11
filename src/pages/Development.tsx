import { Link } from "react-router-dom";
import { ArrowUpRight, Plus } from "lucide-react";
import MissionReveal from "@/components/MissionReveal";

const entries = [
  {
    date: "June 21, 2025",
    title: "Launch day",
    content:
      "The APEX balloon mission launched with SkyCell's payload. The team documented the final electronics assembly, insulated enclosure, and balloon train in the project photo archive.",
  },
  {
    date: "June 18, 2025",
    title: "Final tests",
    content:
      "The Meshtastic network was working and payload packaging was complete, ahead of the APEX launch weekend.",
  },
  {
    date: "May 19, 2025",
    title: "Travel to APEX",
    content:
      "The team booked flights to Boston for the event the following month.",
  },
  {
    date: "May 17, 2025",
    title: "Project showcase",
    content:
      "Work began on the project website after registering the SkyCell domain.",
  },
  {
    date: "May 11, 2025",
    title: "Telemetry dashboard",
    content:
      "The team began building a dashboard to graph and log telemetry from the payload.",
  },
  {
    date: "May 5, 2025",
    title: "First funding",
    content: "The team received its first $100 grant for the project.",
  },
  {
    date: "April 5, 2025",
    title: "Proposal approved",
    content:
      "The proposal was approved and the team began dividing up the project tasks.",
  },
  {
    date: "March 30, 2025",
    title: "Proposal submitted",
    content:
      "The project proposal included a full report, bill of materials, and CAD design.",
  },
  {
    date: "March 17, 2025",
    title: "Team formed",
    content:
      "Four students from across the US and Canada came together to build a project for Hack Club APEX.",
  },
];

const Development = () => (
  <article className="field-notes">
    <section className="journal-intro">
      <div>
        <h1>Building<br/>SkyCell</h1>
        <p>Four students from the US and Canada spent three months building an airborne radio relay. On June 21, 2025, we launched it over Massachusetts.</p>
        <Link to="/dashboard" className="flight-text-link">Replay the flight <ArrowUpRight size={17}/></Link>
      </div>
      <figure>
        <img src="/gallery/hardware-electronics-1600.webp" alt="SkyCell’s flight electronics, exposed wiring and power converter on the workbench." width="1200" height="1600"/>
        <figcaption>Flight electronics before packaging</figcaption>
      </figure>
    </section>
    <section className="journal-pair">
      <MissionReveal><h2>On board</h2>
        <p>Python parsed GPS readings, packaged the measurements and sent them over Meshtastic. The ground station listened for packets and logged what arrived.</p>
        <a className="flight-text-link" href="https://github.com/knivier/SkyCell" target="_blank" rel="noreferrer">Flight software <ArrowUpRight size={17}/></a>
      </MissionReveal>
      <MissionReveal delay={.07}><h2>On screen</h2>
        <p>We built the replay with React, TypeScript and Three.js. It uses the event’s independent APEX-2-T tracker archive. The 915 MHz mesh carried our separate payload data.</p>
        <a className="flight-text-link" href="https://github.com/sharonbasovich/skycell" target="_blank" rel="noreferrer">Website source <ArrowUpRight size={17}/></a>
      </MissionReveal>
    </section>
    <section className="journal-intro journal-rig" id="lessons">
      <figure>
        <img loading="lazy" src="/gallery/hardware-enclosure-1600.webp" alt="SkyCell’s insulated enclosure and antenna." width="1600" height="1200"/>
        <figcaption>The radio antenna and foam enclosure</figcaption>
      </figure>
      <MissionReveal>
        <h2>What the flight taught us</h2>
        <p>Our first buck converter caused brownouts during startup. A power bank got the payload airborne at the cost of a shorter operating window.</p>
        <p>We established a 70 km radio link, but received only a few packets. To keep a link usable over time, we’d revisit antenna placement, transmission intervals and power delivery together.</p>
        <a href="https://github.com/knivier/SkyCell#readme" className="flight-text-link" target="_blank" rel="noreferrer">Flight notes <ArrowUpRight size={17}/></a>
      </MissionReveal>
    </section>
    <section className="journal-log">
      <MissionReveal><h2>Build log</h2></MissionReveal>
      <div>{entries.map((entry,index)=><details key={entry.date} open={index===0}>
        <summary><span>{entry.date}</span><strong>{entry.title}</strong><Plus size={20} aria-hidden="true" /></summary>
        <p>{entry.content}</p>
      </details>)}</div>
    </section>
  </article>
);
export default Development;
