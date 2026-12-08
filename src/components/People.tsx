import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fill, L } from "../labels";
import { missingForShare, useStore } from "../store";
import type { Access, Plan, Role, User } from "../types";
import { Icon, Person, When } from "./ui";

const ACCESS: Access[] = ["leser", "redaktor", "observator"];
/** Most people shown in the search list at once; typing narrows it. */
const MAX_HITS = 50;

/** Suggested access when inviting: supervisors observe, fellow students edit. */
function suggestedAccess(u: User): Access {
  return u.role === "veileder" ? "observator" : "redaktor";
}

/**
 * Sharing: a search field that opens a list of group members when clicked
 * (filtered as you type; each row has Leser / Redaktør / Observatør buttons,
 * the suggested one marked, and picking one invites the person), then "Har tilgang" (owner + invited, each with an access menu and
 * a remove button). Only the
 * owner's practice group can be invited (F14.3); every row has a text status
 * (F15.2) and labelled controls.
 */
export function People({ plan, editable }: { plan: Plan; editable: boolean }) {
  const { state, user, invite, setAccess, removeParticipant, saveInfo } = useStore();
  const [name, setName] = useState("");
  const untitled = missingForShare(plan).title;
  const [q, setQ] = useState("");
  const { showToast } = useStore();

  // Search list: group members not yet in the plan, filtered by the typed
  // name. Opens when the field is clicked; groups can have 100+ members, so
  // the list scrolls and shows at most MAX_HITS rows.
  const term = q.trim().toLowerCase();
  const hits = useMemo(() => {
    const taken = new Set([plan.ownerId, ...plan.participants.map((p) => p.userId)]);
    const order: Role[] = ["veileder", "medstudent", "student"];
    return state.group.memberIds
      .filter((id) => !taken.has(id))
      .map(user)
      .filter((u) => u.name.toLowerCase().includes(term))
      .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || a.name.localeCompare(b.name, "nb"));
  }, [state.group.memberIds, plan, term, user]);
  const shown = hits.slice(0, MAX_HITS);
  const [listOpen, setListOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Access highlighted in the active row (Left/Right to change); starts at the suggested one.
  const [activeAccess, setActiveAccess] = useState<Access | null>(null);
  const combo = useRef<HTMLDivElement>(null);
  useEffect(() => setActive(0), [term, listOpen]);
  useEffect(() => setActiveAccess(null), [active, term]);
  useEffect(() => {
    if (!listOpen) return;
    const onDown = (e: MouseEvent) => !combo.current?.contains(e.target as Node) && setListOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [listOpen]);
  useEffect(() => {
    combo.current?.querySelector(".share-opt.is-active")?.scrollIntoView({ block: "nearest" });
  }, [active, listOpen]);
  // Fixed position under the field, so the scrolling dialog does not clip the list.
  const [dropPos, setDropPos] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    if (!listOpen) return;
    const place = () => {
      const r = combo.current?.querySelector("input")?.getBoundingClientRect();
      if (r) setDropPos({ left: r.left, top: r.bottom + 4, width: r.width, maxHeight: Math.max(160, Math.min(320, window.innerHeight - r.bottom - 16)) });
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [listOpen]);

  // Picking an access in a person's row invites them; it can be changed under "Har tilgang".
  const pick = (u: User, a: Access) => {
    invite(plan.id, u.id, a);
    setQ("");
    setListOpen(false);
    showToast(fill(L.shareInvited, { name: u.name, access: L.access[a] }));
  };

  const statusText = (userId: string, seenAt: string | null) => {
    const obs = plan.observations.find((o) => o.observerId === userId);
    if (obs && !obs.endedAt) return <span className="tone-purple">{L.pObserving}</span>;
    if (obs) return <span className="tone-green">{L.pObserved}</span>;
    if (seenAt)
      return (
        <span>
          {fill(L.pSeen, { when: "" })}
          <When iso={seenAt} />
        </span>
      );
    return <span className="tone-yellow">{L.pInvited}</span>;
  };

  // A plan cannot be shared without a name: ask for it here, then show the invite list. Date and time are optional.
  const nameFirst = editable && untitled && (
    <form
      className="picker name-first"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) saveInfo(plan.id, { ...plan.info, title: name.trim() });
      }}
    >
      <label className="field-label" htmlFor="share-name">
        {L.shareNeedsName}
      </label>
      <p className="muted small">{L.shareNeedsNameHint}</p>
      <div className="row">
        <input id="share-name" autoFocus placeholder={L.fTitlePh} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn btn-primary" type="submit" disabled={!name.trim()}>
          {L.shareSaveName}
        </button>
      </div>
    </form>
  );


  // Read-only view (not the owner, or the plan is completed): who has which access.
  if (!editable)
    return (
      <div className="people-panel">
        <h3 className="people-h">{L.peopleWithAccess}</h3>
        <div className="people-list">
          <Person user={user(plan.ownerId)} sub={L.owner} />
          {plan.participants.length === 0 && <p className="muted small">{L.noOneInvited}</p>}
          {plan.participants.map((p) => (
            <div key={p.userId} className="people-row">
              <Person user={user(p.userId)} sub={statusText(p.userId, p.seenAt)} />
              <span className={`access-tag access-${p.access}`} title={L.accessHint[p.access]}>
                {L.access[p.access]}
              </span>
            </div>
          ))}
        </div>
        <AccessRights open={false} />
      </div>
    );

  return (
    <div className="people-panel share-panel">
      {nameFirst}
      {!untitled && (
        <>
          <label className="sr-only" htmlFor="invite-q">
            {fill(L.shareSearch, { group: state.group.name })}
          </label>
          <div className="share-combo" ref={combo}>
            <svg className="share-combo-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              id="invite-q"
              className="share-search"
              type="text"
              role="combobox"
              aria-expanded={listOpen}
              aria-controls="invite-list"
              aria-autocomplete="list"
              aria-activedescendant={listOpen && shown[active] ? `opt-${shown[active].id}` : undefined}
              autoComplete="off"
              autoFocus
              placeholder={fill(L.shareSearch, { group: state.group.name })}
              value={q}
              onClick={() => setListOpen(true)}
              onChange={(e) => {
                setQ(e.target.value);
                setListOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  if (!listOpen) setListOpen(true);
                  else setActive((i) => Math.min(i + 1, shown.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && listOpen && shown[active]) {
                  e.preventDefault();
                  const cur = ACCESS.indexOf(activeAccess ?? suggestedAccess(shown[active]));
                  setActiveAccess(ACCESS[(cur + (e.key === "ArrowRight" ? 1 : ACCESS.length - 1)) % ACCESS.length]);
                } else if (e.key === "Enter" && listOpen && shown[active]) {
                  e.preventDefault();
                  pick(shown[active], activeAccess ?? suggestedAccess(shown[active]));
                } else if (e.key === "Escape" && listOpen) {
                  e.stopPropagation();
                  setListOpen(false);
                }
              }}
            />
            {listOpen && dropPos && (
              <div className="share-drop" style={dropPos}>
                {shown.length === 0 ? (
                  <p className="share-drop-empty">{fill(term ? L.noMatch : L.allInvited, { group: state.group.name })}</p>
                ) : (
                  <>
                  <p className="share-drop-legend" aria-hidden="true">{L.shareLegend}</p>
                  <ul id="invite-list" role="listbox" aria-label={L.shareHits}>
                    {shown.map((u, i) => (
                      <li
                        key={u.id}
                        id={`opt-${u.id}`}
                        role="option"
                        aria-selected={i === active}
                        className={`share-opt ${i === active ? "is-active" : ""}`}
                        onMouseEnter={() => setActive(i)}
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        <Person user={u} />
                        <span className="share-opt-roles" role="group" aria-label={fill(L.accessLabel, { name: u.name })}>
                          {ACCESS.map((a) => {
                            const rec = a === suggestedAccess(u);
                            const hot = i === active && a === (activeAccess ?? suggestedAccess(u));
                            return (
                              <button
                                key={a}
                                type="button"
                                tabIndex={-1}
                                className={`share-role ${rec ? "is-rec" : ""} ${hot ? "is-hot" : ""}`}
                                title={`${L.accessHint[a]}${rec ? ` (${L.shareSuggested})` : ""}`}
                                aria-label={fill(L.shareAddAs, { access: L.access[a] }) + `: ${u.name}${rec ? `, ${L.shareSuggested.toLowerCase()}` : ""}`}
                                onClick={() => pick(u, a)}
                              >
                                {L.access[a]}
                              </button>
                            );
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                  </>
                )}
                {hits.length > shown.length && <p className="share-drop-more">{fill(L.shareMoreHits, { n: shown.length, total: hits.length })}</p>}
              </div>
            )}
          </div>

          <section aria-labelledby="share-has">
            <h3 id="share-has" className="people-h">
              {L.shareHasAccess} <span className="muted">· {plan.participants.length + 1}</span>
            </h3>
            <ul className="share-list">
              <li className="share-row">
                <Person user={user(plan.ownerId)} sub={L.ownerYou} />
                <span className="share-owner">{L.owner}</span>
              </li>
              {plan.participants.map((p) => {
                const u = user(p.userId);
                return (
                  <li key={p.userId} className="share-row">
                    <Person user={u} sub={statusText(p.userId, p.seenAt)} />
                    <AccessMenu
                      value={p.access}
                      label={fill(L.accessLabel, { name: u.name })}
                      onChange={(a) => {
                        setAccess(plan.id, u.id, a);
                        showToast(fill(L.shareChanged, { name: u.name, access: L.access[a] }));
                      }}
                    />
                    <button
                      className="icon-btn share-remove"
                      aria-label={`${L.shareRemove}: ${u.name}`}
                      title={L.shareRemove}
                      onClick={() => {
                        removeParticipant(plan.id, u.id);
                        showToast(fill(L.shareRemoved, { name: u.name }));
                      }}
                    >
                      <Icon name="close" size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          <AccessRights open={false} />
        </>
      )}
    </div>
  );
}

/**
 * Access dropdown: shows the current level; the menu lists each level with
 * what it allows. Removing access is a separate button next to the menu.
 */
function AccessMenu({ value, onChange, label, suggested }: { value?: Access; onChange: (a: Access) => void; label: string; suggested?: Access }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ right: number; top?: number; bottom?: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // Fixed position, so the menu is not clipped by the scrolling dialog; opens upwards when needed.
  const toggle = () => {
    if (open) return setOpen(false);
    const r = btn.current!.getBoundingClientRect();
    const right = window.innerWidth - r.right;
    setPos(window.innerHeight - r.bottom > 300 ? { right, top: r.bottom + 4 } : { right, bottom: window.innerHeight - r.top + 4 });
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("resize", close);
    document.querySelector(".dialog")?.addEventListener("scroll", close);
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", close);
      document.querySelector(".dialog")?.removeEventListener("scroll", close);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <span className="access-menu" ref={box}>
      <button ref={btn} className={`access-btn ${value ? `access-${value}` : "is-empty"}`} aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${value ? L.access[value] : L.sharePick}`} onClick={toggle}>
        {value ? L.access[value] : L.sharePick} <span aria-hidden="true">▾</span>
      </button>
      {open && pos && (
        <div className="access-pop" role="menu" aria-label={label} style={pos}>
          {ACCESS.map((a) => (
            <button
              key={a}
              role="menuitemradio"
              aria-checked={a === value}
              className={`access-opt ${a === value ? "is-on" : ""}`}
              onClick={() => {
                setOpen(false);
                if (a !== value) onChange(a);
              }}
            >
              <span className="access-check" aria-hidden="true">
                {a === value ? "✓" : ""}
              </span>
              <span>
                <span className="access-opt-name">
                  {L.access[a]}
                  {a === suggested && <span className="access-suggest">{L.shareSuggested}</span>}
                </span>
                <span className="access-opt-desc">{L.accessHint[a]}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

type Who = "owner" | Access;
const WHO: Who[] = ["owner", "leser", "redaktor", "observator"];
/** What each access level may do. Mirrors the checks in PlanView, ObserveView and store. */
const RIGHTS: { key: Exclude<keyof typeof L.rights, "title" | "yes" | "no" | "feedbackNote" | "after">; who: Who[] }[] = [
  { key: "read", who: ["owner", "leser", "redaktor", "observator"] },
  { key: "write", who: ["owner", "redaktor", "observator"] },
  { key: "annotate", who: ["owner", "redaktor", "observator"] },
  { key: "resolve", who: ["owner", "redaktor", "observator"] },
  { key: "observe", who: ["owner", "observator"] },
  { key: "media", who: ["owner", "observator"] },
  { key: "react", who: ["owner", "leser", "redaktor", "observator"] },
  { key: "feedback", who: ["observator"] },
  { key: "manage", who: ["owner"] },
];

/** A small table explaining Eier / Leser / Redaktør / Observatør. */
function AccessRights({ open }: { open: boolean }) {
  return (
    <details className="rights" open={open}>
      <summary>{L.rights.compare}</summary>
      <table className="rights-table">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">{L.rights.title}</span>
            </th>
            {WHO.map((w) => (
              <th key={w} scope="col">
                {w === "owner" ? L.owner : L.access[w]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RIGHTS.map((r) => (
            <tr key={r.key}>
              <th scope="row">
                {L.rights[r.key]}
                {r.key === "feedback" && <span className="rights-note">{L.rights.feedbackNote}</span>}
              </th>
              {WHO.map((w) => {
                const ok = r.who.includes(w);
                return (
                  <td key={w} className={ok ? "is-yes" : "is-no"}>
                    <span aria-hidden="true">{ok ? "✓" : "–"}</span>
                    <span className="sr-only">{ok ? L.rights.yes : L.rights.no}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">{L.rights.after}</p>
    </details>
  );
}
