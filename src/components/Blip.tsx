"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./Blip.module.css";

/*
 * Blip — pixel slime mascot that sits in the bottom-right corner.
 * Blinks, follows the cursor with its eyes, walks around on two little
 * feet when idle, yawns and falls asleep (with floating Z's) after a
 * while, and calls `onOpen` when clicked (used to open the terminal shell).
 */

type Mood = "idle" | "walk" | "wake" | "yawn" | "sleep";

type Px = { x: number; y: number; c: string };

const WALK_AFTER_S = 6;      // idle seconds before Blip goes for a stroll
const SLEEP_AFTER_S = 18;    // idle seconds before Blip falls asleep
const WAKE_RADIUS_PX = 110;  // cursor this close wakes Blip up
const SPEED_PX_S = 38;       // walking speed
const STRIDE_PX = 26;        // distance covered by one full step cycle

// ── Sprite (24 × 23 grid) ──────────────────────────────────────────────────
const RAMP = ["#d8fbf6", "#8fe8dc", "#4fd3c3", "#2ec4b6", "#21a89b", "#178276", "#0f5f57"];
const INK = "#0F172A";

function buildBody(): Px[] {
    const top = 5, bottom = 21, cx = 11.5, cy = 15.2, rx = 11.2, ry = 9.6;
    const inside = (x: number, y: number) => {
        if (y > bottom || y < top) return false;
        const X = (x + 0.5 - cx) / rx, Y = (y + 0.5 - cy) / ry;
        return X * X + Y * Y <= 1;
    };
    const out: Px[] = [];
    for (let y = 0; y < 23; y++) {
        for (let x = 0; x < 24; x++) {
            if (!inside(x, y)) continue;
            const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
            if (edge) { out.push({ x, y, c: INK }); continue; }
            const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
            const l = 0.55 - (nx * -0.55 + ny * -0.75) * 0.9 + (ny > 0.55 ? 0.35 : 0);
            let i = Math.max(0, Math.min(6, Math.round(l * 4.2)));
            if ((x + y) % 2 === 0 && Math.abs(l * 4.2 - Math.round(l * 4.2)) > 0.32) i = Math.min(6, i + 1); // dither
            if (nx > 0.62 && ny > -0.2 && ny < 0.5) i = Math.max(1, i - 2); // rim light
            out.push({ x, y, c: RAMP[i] });
        }
    }
    return out;
}

const BODY = buildBody();

// [x, y, w, h, color]
type R = [number, number, number, number, string];
const DECOR: R[] = [
    // shine
    [6, 9, 2, 1, "#fff"], [5, 10, 1, 2, "#fff"], [9, 8, 1, 1, "#fff"],
    // sprout stem + leaves
    [11, 4, 1, 2, INK], [11, 2, 1, 2, "#3b7a2a"],
    [8, 1, 3, 1, INK], [7, 2, 1, 1, INK], [8, 2, 3, 1, "#FF6B35"], [10, 3, 1, 1, INK], [9, 3, 1, 1, "#c94e1c"],
    [12, 0, 3, 1, INK], [15, 1, 1, 1, INK], [12, 1, 3, 1, "#ff8a57"], [12, 2, 1, 1, INK], [13, 2, 2, 1, "#FF6B35"],
    // cheeks
    [4, 16, 3, 1, "#ff9a6e"], [17, 16, 3, 1, "#ff9a6e"],
];
// feet (drawn behind the body) — x is the left edge of each foot
const FOOT = (x: number): R[] => [[x, 20, 4, 4, INK], [x + 1, 20, 2, 3, "#178276"], [x + 1, 22, 2, 1, "#0f5f57"]];

const EYES_OPEN: R[] = [
    [7, 12, 3, 3, INK], [7, 12, 1, 1, "#fff"], [9, 14, 1, 1, "#555"],
    [14, 12, 3, 3, INK], [14, 12, 1, 1, "#fff"], [16, 14, 1, 1, "#555"],
];
const EYES_SHUT: R[] = [
    [7, 13, 1, 1, INK], [8, 14, 1, 1, INK], [9, 13, 1, 1, INK],
    [14, 13, 1, 1, INK], [15, 14, 1, 1, INK], [16, 13, 1, 1, INK],
];
const MOUTH: R[] = [[11, 16, 2, 1, INK]];
const MOUTH_YAWN: R[] = [[10, 16, 4, 3, INK], [11, 18, 2, 1, "#e2566b"]];

const Z_GLYPH = ["#####", "...#.", "..#..", ".#...", "#####"];

function Rects({ list }: { list: R[] }) {
    return (
        <>
            {list.map(([x, y, w, h, c], i) => (
                <rect key={i} x={x} y={y} width={w} height={h} fill={c} />
            ))}
        </>
    );
}

function PixelZ({ size, left, top }: { size: number; left: number; top: number }) {
    return (
        <svg
            className={styles.z}
            width={size * 5}
            height={size * 5}
            viewBox="0 0 5 5"
            shapeRendering="crispEdges"
            style={{ left, top }}
            aria-hidden="true"
        >
            {Z_GLYPH.flatMap((row, y) =>
                [...row].map((ch, x) =>
                    ch === "#" ? (
                        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#FF6B35" stroke={INK} strokeWidth={0.15} />
                    ) : null
                )
            )}
        </svg>
    );
}

// ── Component ──────────────────────────────────────────────────────────────

export default function Blip({ onOpen, hidden = false }: { onOpen: () => void; hidden?: boolean }) {
    const [mood, setMood] = useState<Mood>("idle");
    const [blink, setBlink] = useState(false);
    const [look, setLook] = useState({ x: 0, y: 0 });

    // DOM nodes animated every frame (kept out of React state on purpose)
    const btnRef = useRef<HTMLButtonElement>(null);
    const legLRef = useRef<SVGGElement>(null);
    const legRRef = useRef<SVGGElement>(null);
    const bodyRef = useRef<SVGGElement>(null);
    const flipRef = useRef<SVGGElement>(null);

    const moodRef = useRef<Mood>("idle");
    const idleRef = useRef(0);
    const graceRef = useRef(0);
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
    const reducedMotion = useRef(false);

    // walking engine state
    const walk = useRef({ x: 0, target: 0, facing: -1, phase: 0, onArrive: null as null | (() => void) });

    const later = useCallback((fn: () => void, ms: number) => {
        timers.current.push(setTimeout(fn, ms));
    }, []);

    const clearTimers = useCallback(() => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
    }, []);

    const go = useCallback((next: Mood) => {
        moodRef.current = next;
        setMood(next);
    }, []);

    const walkTo = useCallback((target: number, onArrive?: () => void) => {
        const w = walk.current;
        w.target = target;
        w.onArrive = onArrive ?? null;
        if (target !== w.x) w.facing = target < w.x ? -1 : 1;
        go("walk");
    }, [go]);

    const goHomeAndIdle = useCallback(() => walkTo(0, () => go("idle")), [walkTo, go]);

    // walk somewhere to the left, look around, then walk back
    const stroll = useCallback(() => {
        if (reducedMotion.current) return;
        clearTimers();
        const maxDist = Math.max(60, window.innerWidth - 160);
        const dest = -Math.min(maxDist, 90 + Math.round(Math.random() * 170));
        walkTo(dest, () => {
            go("idle");
            const w = walk.current;
            later(() => { w.facing = -w.facing; }, 700);
            later(() => { w.facing = -w.facing; }, 1400);
            later(goHomeAndIdle, 1900);
        });
    }, [clearTimers, walkTo, go, later, goHomeAndIdle]);

    const fallAsleep = useCallback(() => {
        clearTimers();
        const doSleep = () => {
            graceRef.current = Date.now() + 2500;
            go("yawn");
            later(() => moodRef.current === "yawn" && go("sleep"), 1400);
        };
        if (Math.abs(walk.current.x) > 1) walkTo(0, doSleep);
        else doSleep();
    }, [clearTimers, go, later, walkTo]);

    const wake = useCallback(() => {
        clearTimers();
        go("wake");
        later(() => moodRef.current === "wake" && go("idle"), 460);
    }, [clearTimers, go, later]);

    // reduced motion + cleanup
    useEffect(() => {
        reducedMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        return () => timers.current.forEach(clearTimeout);
    }, []);

    // frame loop: position, legs, body sway, facing direction
    useEffect(() => {
        let raf = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const w = walk.current;
            const walking = moodRef.current === "walk";

            if (walking) {
                const d = w.target - w.x;
                const step = Math.sign(d) * Math.min(Math.abs(d), SPEED_PX_S * dt);
                w.x += step;
                w.phase += (Math.abs(step) / STRIDE_PX) * Math.PI * 2;
                if (Math.abs(w.target - w.x) < 0.5) {
                    w.x = w.target;
                    w.phase = 0;
                    const cb = w.onArrive;
                    w.onArrive = null;
                    if (cb) cb(); else go("idle");
                }
            } else {
                w.phase *= 0.85; // settle feet back under the body
            }

            const swing = walking ? 1.3 : 0;
            const lift = walking ? 0.9 : 0;
            const legT = (p: number) =>
                `translate(${(Math.sin(p) * swing).toFixed(2)} ${(-Math.max(0, Math.cos(p)) * lift).toFixed(2)})`;
            legLRef.current?.setAttribute("transform", legT(w.phase));
            legRRef.current?.setAttribute("transform", legT(w.phase + Math.PI));

            const bob = walking ? Math.abs(Math.sin(w.phase)) * 0.6 : 0;
            const tilt = walking ? Math.sin(w.phase) * 2.2 : 0;
            bodyRef.current?.setAttribute("transform", `translate(0 ${bob.toFixed(2)}) rotate(${tilt.toFixed(2)} 12 21)`);
            flipRef.current?.setAttribute("transform", w.facing > 0 ? "translate(24 0) scale(-1 1)" : "");
            if (btnRef.current) btnRef.current.style.transform = `translateX(${w.x.toFixed(1)}px)`;

            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [go]);

    // blinking
    useEffect(() => {
        const id = setInterval(() => {
            const m = moodRef.current;
            if (m !== "idle" && m !== "walk") return;
            setBlink(true);
            setTimeout(() => setBlink(false), 120);
        }, 3200);
        return () => clearInterval(id);
    }, []);

    // idle clock → stroll → sleep (paused while the terminal is open)
    useEffect(() => {
        if (hidden) return;
        idleRef.current = 0;
        const id = setInterval(() => {
            idleRef.current++;
            if (moodRef.current !== "idle") return;
            if (idleRef.current === WALK_AFTER_S) stroll();
            else if (idleRef.current >= SLEEP_AFTER_S) fallAsleep();
        }, 1000);
        return () => clearInterval(id);
    }, [hidden, stroll, fallAsleep]);

    // eyes follow cursor; wake when the cursor comes near
    useEffect(() => {
        let frame = 0;
        const onMove = (e: MouseEvent) => {
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                const el = btnRef.current;
                if (!el) return;
                const b = el.getBoundingClientRect();
                const dx = e.clientX - (b.left + b.width / 2);
                const dy = e.clientY - (b.top + b.height / 2);
                const m = moodRef.current;
                if (m !== "sleep" && m !== "yawn") {
                    // eyes live inside the flipped group, so mirror x when facing right
                    const nx = (Math.abs(dx) > 40 ? Math.sign(dx) : 0) * (walk.current.facing > 0 ? -1 : 1);
                    const ny = Math.abs(dy) > 40 ? Math.sign(dy) : 0;
                    setLook(prev => (prev.x === nx && prev.y === ny ? prev : { x: nx, y: ny }));
                }
                if (Math.hypot(dx, dy) < WAKE_RADIUS_PX) {
                    idleRef.current = 0;
                    if ((m === "sleep" || m === "yawn") && Date.now() > graceRef.current) wake();
                }
            });
        };
        window.addEventListener("mousemove", onMove);
        return () => {
            window.removeEventListener("mousemove", onMove);
            cancelAnimationFrame(frame);
        };
    }, [wake]);

    const handleClick = () => {
        idleRef.current = 0;
        if (moodRef.current === "walk") {
            clearTimers();
            walk.current.target = walk.current.x; // stop where he is
        } else {
            wake();
        }
        onOpen();
    };

    const eyesClosed = mood === "sleep" || mood === "yawn" || blink;

    return (
        <button
            ref={btnRef}
            type="button"
            className={`${styles.blip} ${styles[mood]} ${hidden ? styles.hide : ""}`}
            onClick={handleClick}
            aria-label="Open terminal chat"
            id="terminal-open-btn"
        >
            <span className={styles.tip} aria-hidden="true">&gt;_ ask me</span>

            <span className={styles.zz} aria-hidden="true">
                <PixelZ size={2.4} left={0} top={62} />
                <PixelZ size={3.4} left={8} top={50} />
                <PixelZ size={4.6} left={18} top={36} />
            </span>

            <span className={styles.sprite}>
                <svg className={styles.svg} viewBox="0 0 24 25" shapeRendering="crispEdges" aria-hidden="true">
                    <g ref={flipRef}>
                        <g ref={legLRef}><Rects list={FOOT(6)} /></g>
                        <g ref={legRRef}><Rects list={FOOT(14)} /></g>
                        <g ref={bodyRef}>
                            {BODY.map(p => (
                                <rect key={`${p.x}-${p.y}`} x={p.x} y={p.y} width={1} height={1} fill={p.c} />
                            ))}
                            <Rects list={DECOR} />
                            <g transform={`translate(${look.x} ${look.y})`}>
                                <Rects list={eyesClosed ? EYES_SHUT : EYES_OPEN} />
                            </g>
                            <Rects list={mood === "yawn" ? MOUTH_YAWN : MOUTH} />
                            {mood === "sleep" && (
                                <circle className={styles.bubble} cx={15.5} cy={16.2} r={2.2} fill="#d8fbf6" stroke={INK} strokeWidth={0.5} />
                            )}
                        </g>
                    </g>
                </svg>
            </span>

            <span className={styles.shadow} aria-hidden="true" />
        </button>
    );
}
