import { useEffect, useMemo, useState } from "react";
import type { CaseScenario } from "../domain/cases/types";
import type { Setup } from "../workflow/types";
import { categories, level, matches, objectives, objectiveText, phases, type Props } from "./display";
import { CaseNotes, CategoryIcon, Icon, Search } from "./Kit.web";
import { Template } from "./Editor.web";

type LibraryProps = Props & { template?: Setup };

// Browser preferences contain only account-bound opaque references. Reusable
// exercise settings come from authorised history, never from browser storage.
async function keyFor(text: string) {
  const data = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(data), v => v.toString(16).padStart(2, "0")).join("");
}

function useStars(uid:string, catalogue: CaseScenario[]) {
  const [refs, setRefs] = useState<Map<string, string>>(new Map());
  const [starred, setStarred] = useState<string[]>([]);
  const [error, errorMessage] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all(catalogue.map(async c => [c.id, "cf:star:1:" + await keyFor(JSON.stringify([uid,c.id]))] as const))
      .then(pairs => {
        if (!active) return;
        setRefs(new Map(pairs));
        setStarred(pairs.filter(([,key]) => localStorage.getItem(key) === "1").map(([id]) => id));
      }).catch(() => { if (active) errorMessage(true); });
    return () => { active = false; };
  }, [uid, catalogue]);
  function toggle(id: string) {
    const key = refs.get(id);
    if (!key) return;
    const remove = starred.includes(id);
    try {
      if (remove) localStorage.removeItem(key);
      else localStorage.setItem(key, "1");
      setStarred(remove ? starred.filter(x => x !== id) : [...starred, id]);
      errorMessage(false);
    } catch { errorMessage(true); }
  }
  return { refs, starred, toggle, error };
}

function SetupView({scenario, template, send, pending, connected, back}: LibraryProps & {scenario: CaseScenario; back:()=>void}) {
  const initial = template?.caseId === scenario.id ? template : {caseId: scenario.id, hlrMode: "BLS" as const};
  const [setup, change] = useState<Setup>(initial);
  const goals = objectives(scenario, setup.hlrMode);
  const {sex, age} = scenario.patientInfo;
  return <form className="cf-setup" onSubmit={e => {
    e.preventDefault();
    if (!pending && connected) void send({type: "create", setup});
  }}>
    <button className="cf-link cf-mobile" type="button" onClick={back}><Icon name="left"/> Alle cases</button>
    <span className="cf-kicker">{categories[scenario.category ?? "MEDICAL"]} · {(setup.sex ?? sex) === "M" ? "Mand" : "Kvinde"} · {setup.age ?? age} år</span>
    <h2>{scenario.title}</h2>
    <p className="cf-brief">{scenario.dispatchText || scenario.subtitle}</p>
    {scenario.category === "HLR" && <div className="cf-row cf-between">
      <strong>HLR-niveau</strong>
      <div className="cf-choice">{(["BLS", "ALS"] as const).map(m => <button key={m} type="button"
        aria-pressed={setup.hlrMode === m} onClick={() => change({...setup, hlrMode:m})}>{m}</button>)}</div>
    </div>}
    <h3 className="cf-row"><Icon name="pin"/> Læringsmål</h3>
    {!goals.length && <p className="cf-muted">Åben øvelse uden faste mål. Aftal fokus med deltagerne.</p>}
    <ul className="cf-objectives">{goals.slice(0,3).map((g,i) =>
      <li key={i}>{g.importance === "FORBIDDEN" ? "Undgå " : ""}{objectiveText(g)}</li>)}</ul>
    {goals.length > 3 && <details className="cf-quiet"><summary>Vis {goals.length - 3} flere mål</summary>
      <ul className="cf-objectives">{goals.slice(3).map((g,i) =>
        <li key={i}>{g.importance === "FORBIDDEN" ? "Undgå " : ""}{objectiveText(g)}</li>)}</ul></details>}
    <Template scenario={scenario} setup={setup} change={change}/>
    <CaseNotes scenario={scenario}/>
    <p className="cf-hint">Kør alene, eller invitér elever, monitor og assistent efter klargøring. PPJ er valgfrit.</p>
    {Boolean(template?.caseId === scenario.id || setup.vitals || setup.rhythm || setup.sex || setup.age != null || setup.transitionIds?.length) &&
      <p className="cf-accent">Tilpasset øvelse · {setup.transitionIds?.length || 0} automatiske skift</p>}
    <button className="cf-primary cf-wide" type="submit" data-testid="case-create" disabled={pending || !connected}>
      Klargør øvelse <Icon name="next"/>
    </button>
  </form>;
}

export function Library(props: LibraryProps) {
  const {view:{uid, catalogue, history}, template, pending, send, connected} = props;
  const [historyTab, setHistoryTab] = useState(false);
  const [category, setCategory] = useState("");
  const [filter, setFilter] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(18);
  const [selected, select] = useState(template?.caseId);
  const [phoneDetail, setDetail] = useState(Boolean(template));
  const {starred, toggle, refs, error} = useStars(uid, catalogue);
  const results = useMemo(() => {
    const recent = [...history].sort((a,b) => b.updatedAt - a.updatedAt).map(v => v.caseId);
    const cases = catalogue.filter(c =>
      (!category || category === c.category) && (!difficulty || difficulty === level(c))
      && (filter !== "stars" || starred.includes(c.id)) && (filter !== "recent" || recent.includes(c.id))
      && matches([c.title, c.subtitle, c.caseType, c.diagnosis, c.dispatchText, ...c.expectedActions.map(objectiveText)].join(" "), query));
    return filter === "recent" ? cases.sort((a,b) => recent.indexOf(a.id)-recent.indexOf(b.id)) : cases;
  }, [category,catalogue,difficulty,query,starred,filter,history]);
  const scenario = results.find(c => c.id === selected) ?? results[0];
  const tab = (historySelected: boolean) => { setHistoryTab(historySelected); setDetail(false); };
  return <section className={"cf-main cf-library" + (phoneDetail && scenario ? " cf-detail" : "")}>
    <div className="cf-row cf-between cf-page-title">
      <h1>{historyTab ? "Øvelseshistorik" : "Casebibliotek"}</h1>
      <div className="cf-choice">
        <button aria-pressed={!historyTab} onClick={() => tab(false)}><Icon name="book"/> Cases</button>
        <button aria-pressed={historyTab} onClick={() => tab(true)} data-testid="history"><Icon name="history"/> Historik</button>
      </div>
    </div>
    {historyTab ? <section className="cf-history">
      {!history.length && <p className="cf-muted">Du har ingen gemte øvelser her endnu.</p>}
      {history.map(h => <button key={h.sessionId} data-testid={"session-"+h.sessionId}
        className="cf-history-row" disabled={pending || !connected}
        onClick={() => void send({type:"open",sessionId:h.sessionId})}>
        <span><b>{h.title}</b><small>{new Date(h.updatedAt).toLocaleString("da-DK")} · {h.sessionId.slice(-6)}</small></span>
        <span className="cf-accent">{phases[h.status]}</span><Icon name="right"/>
      </button>)}
    </section> : <div className="cf-library-grid">
      <section className="cf-results">
        <div className="cf-filters">
          <div className="cf-row">
            <Search name="case-search" value={query} change={setQuery} hint="Søg efter case, symptom eller mål"/>
            <select aria-label="Sværhedsgrad" value={difficulty} onChange={e => setDifficulty(e.target.value)}>
              <option value="">Alle niveauer</option>
              {["Niveau 1","Niveau 2","Niveau 3","Ikke angivet"].map(v => <option key={v}>{v}</option>)}
            </select>
          </div>
          <div className="cf-row cf-category">
            <button aria-pressed={!category} onClick={() => setCategory("")}>Alle</button>
            {Object.entries(categories).map(([k,v]) => <button key={k} aria-pressed={category===k} onClick={() => setCategory(k)}>{v}</button>)}
          </div>
          <div className="cf-row cf-sort">
            <small>{results.length} {results.length === 1 ? "case" : "cases"}</small>
            <button aria-pressed={filter === "stars"} onClick={() => setFilter(filter === "stars" ? "" : "stars")}><Icon name="star" size={15}/> Favoritter</button>
            <button aria-pressed={filter === "recent"} onClick={() => setFilter(filter === "recent" ? "" : "recent")}><Icon name="history" size={15}/> Seneste</button>
          </div>
          {error && <p role="alert">Favoritterne kunne ikke gemmes i denne browser.</p>}
        </div>
        <div className="cf-scroll" key={[query, category, difficulty, filter].join("|")}>
          {!results.length && <div className="cf-empty"><p>Ingen cases matcher dit valg.</p>
            <button className="cf-link" onClick={() => {setDifficulty(""); setCategory(""); setQuery(""); setFilter("");}}>Nulstil filtre</button>
          </div>}
          {results.slice(0,limit).map(c => {
            const isStar = starred.includes(c.id);
            return <div key={c.id} className={"cf-row cf-case" + (c === scenario ? " cf-selected" : "")}>
              <button data-testid={"case-"+c.id} className="cf-select" aria-pressed={c === scenario}
                onClick={() => { select(c.id); setDetail(true); }}>
                <CategoryIcon scenario={c}/>
                <span><b>{c.title}</b><small>{categories[c.category ?? "MEDICAL"]} · {c.patientInfo.age} år{c.meta?.difficultyKnown === false ? "" : " · "+level(c)}</small></span>
              </button>
              <button aria-label={"Favorit · "+c.title} aria-pressed={isStar} className="cf-icon" disabled={!refs.has(c.id)} onClick={() => toggle(c.id)}>
                <Icon name="star" fill={isStar}/>
              </button>
            </div>;
          })}
          {results.length > limit && <button className="cf-wide cf-link" onClick={() => setLimit(limit + 30)}>Vis flere cases</button>}
        </div>
      </section>
      {scenario && <SetupView {...props} key={scenario.id} scenario={scenario} back={() => setDetail(false)}/>}
    </div>}
  </section>;
}
