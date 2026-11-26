import { useEffect, useRef } from 'react';

interface Star {
  x: number;
  y: number;
  z: number; // 0.25 (far) to 1.0 (near)
  radius: number;
  baseAlpha: number;
  twinkleSpeed: number;
  twinklePhase: number;
  color: string;
}

interface WarpStreak {
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  life: number;
  maxLife: number;
  hue: string;
}

interface Nebula {
  xFrac: number;
  yFrac: number;
  radiusFrac: number;
  driftX: number;
  driftY: number;
  phase: number;
  rgb: [number, number, number];
  alpha: number;
}

const STAR_COLORS = [
  '255, 255, 255',
  '224, 242, 254', // pale cyan
  '165, 243, 252', // cyan
  '199, 210, 254', // soft indigo
  '254, 243, 199', // warm starlight
];

const NEBULAE: Nebula[] = [
  { xFrac: 0.16, yFrac: 0.18, radiusFrac: 0.42, driftX: 0.03, driftY: 0.02, phase: 0.0, rgb: [6, 182, 212], alpha: 0.11 },
  { xFrac: 0.84, yFrac: 0.22, radiusFrac: 0.46, driftX: -0.025, driftY: 0.03, phase: 2.1, rgb: [99, 102, 241], alpha: 0.11 },
  { xFrac: 0.52, yFrac: 0.86, radiusFrac: 0.48, driftX: 0.02, driftY: -0.025, phase: 4.2, rgb: [14, 165, 233], alpha: 0.085 },
  { xFrac: 0.72, yFrac: 0.65, radiusFrac: 0.34, driftX: -0.02, driftY: -0.015, phase: 1.3, rgb: [139, 92, 246], alpha: 0.075 },
];

export function StarfieldCanvas({
  enabled = true,
  alertMode = false,
  warpKey = 0,
}: {
  enabled?: boolean;
  alertMode?: boolean;
  warpKey?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const warpBoostRef = useRef(0);
  const prevWarpKeyRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevWarpKeyRef.current !== null && prevWarpKeyRef.current !== warpKey && warpKey !== 0) {
      warpBoostRef.current = 1.0;
    }
    prevWarpKeyRef.current = warpKey;
  }, [warpKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = enabled && !prefersReducedMotion;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const stars: Star[] = [];
    const streaks: WarpStreak[] = [];

    const initStars = () => {
      stars.length = 0;
      const area = width * height;
      const count = Math.max(110, Math.min(240, Math.floor(area / 9500)));
      for (let i = 0; i < count; i++) {
        const layerRoll = Math.random();
        const z = layerRoll < 0.55 ? 0.3 : layerRoll < 0.85 ? 0.65 : 1.0;
        stars.push({
          x: Math.random() * width,
          y: Math.random() * height,
          z,
          radius: z === 1.0 ? 1.15 + Math.random() * 0.9 : z === 0.65 ? 0.8 + Math.random() * 0.6 : 0.45 + Math.random() * 0.45,
          baseAlpha: z === 1.0 ? 0.72 : z === 0.65 ? 0.52 : 0.34,
          twinkleSpeed: 0.6 + Math.random() * 1.8,
          twinklePhase: Math.random() * Math.PI * 2,
          color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)],
        });
      }
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      initStars();
    };

    resize();
    window.addEventListener('resize', resize);

    // Gentle pointer parallax
    let targetMouseX = 0;
    let targetMouseY = 0;
    let mouseX = 0;
    let mouseY = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (!animate) return;
      targetMouseX = (e.clientX / Math.max(1, width) - 0.5) * 2;
      targetMouseY = (e.clientY / Math.max(1, height) - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let nextStreakAt = performance.now() + 2800 + Math.random() * 4500;
    let lastTime = performance.now();
    let rafId = 0;

    const spawnStreak = () => {
      const fromTop = Math.random() > 0.4;
      const startX = fromTop ? Math.random() * width * 0.85 : width * (0.65 + Math.random() * 0.35);
      const startY = fromTop ? -20 : Math.random() * height * 0.45;
      const angle = (Math.PI * 0.62) + (Math.random() - 0.5) * 0.28; // diagonal down-left
      const speed = 340 + Math.random() * 260;
      streaks.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        length: 70 + Math.random() * 90,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.55,
        hue: Math.random() > 0.35 ? '103, 232, 249' : '199, 210, 254',
      });
    };

    const drawFrame = (now: number, dt: number) => {
      const t = now * 0.001;

      // Smooth pointer parallax easing
      mouseX += (targetMouseX - mouseX) * Math.min(1, dt * 2.5);
      mouseY += (targetMouseY - mouseY) * Math.min(1, dt * 2.5);

      // 1. Deep space base fill
      const baseGrad = ctx.createLinearGradient(0, 0, 0, height);
      baseGrad.addColorStop(0, '#020617');
      baseGrad.addColorStop(0.55, '#03091f');
      baseGrad.addColorStop(1, '#020617');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Drifting cosmic nebulae
      const maxDim = Math.max(width, height);
      for (const neb of NEBULAE) {
        const cx =
          (neb.xFrac + Math.sin(t * 0.12 + neb.phase) * neb.driftX) * width - mouseX * 14;
        const cy =
          (neb.yFrac + Math.cos(t * 0.1 + neb.phase) * neb.driftY) * height - mouseY * 10;
        const r = neb.radiusFrac * maxDim;
        const pulse = 0.88 + 0.12 * Math.sin(t * 0.35 + neb.phase);

        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, `rgba(${neb.rgb[0]}, ${neb.rgb[1]}, ${neb.rgb[2]}, ${(neb.alpha * pulse).toFixed(4)})`);
        grad.addColorStop(0.55, `rgba(${neb.rgb[0]}, ${neb.rgb[1]}, ${neb.rgb[2]}, ${(neb.alpha * 0.32 * pulse).toFixed(4)})`);
        grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      // Optional red-alert ambient pulse when hostile fleets are inbound
      if (alertMode) {
        const alertPulse = 0.05 + 0.04 * (0.5 + 0.5 * Math.sin(t * 2.8));
        const alertGrad = ctx.createRadialGradient(width * 0.5, 0, 0, width * 0.5, 0, maxDim * 0.7);
        alertGrad.addColorStop(0, `rgba(244, 63, 94, ${alertPulse.toFixed(4)})`);
        alertGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
        ctx.fillStyle = alertGrad;
        ctx.fillRect(0, 0, width, height);
      }

      // 3. Subtle sci-fi orbital radar arcs in deep background
      ctx.save();
      const orbitCx = width * 0.78 - mouseX * 8;
      const orbitCy = height * 0.32 - mouseY * 6;
      const baseR = Math.min(width, height) * 0.34;
      ctx.strokeStyle = alertMode ? 'rgba(244, 63, 94, 0.06)' : 'rgba(34, 211, 238, 0.045)';
      ctx.lineWidth = 1;

      for (let ring = 0; ring < 3; ring++) {
        const r = baseR * (0.65 + ring * 0.38);
        ctx.beginPath();
        ctx.arc(orbitCx, orbitCy, r, 0, Math.PI * 2);
        ctx.stroke();

        // Rotating orbital arc segment
        const arcStart = t * (0.045 * (ring % 2 === 0 ? 1 : -1)) + ring * 1.7;
        ctx.save();
        ctx.strokeStyle = alertMode ? 'rgba(251, 113, 133, 0.14)' : 'rgba(56, 189, 248, 0.12)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(orbitCx, orbitCy, r, arcStart, arcStart + 0.55);
        ctx.stroke();

        // Tiny orbiting satellite node
        const dotX = orbitCx + Math.cos(arcStart + 0.55) * r;
        const dotY = orbitCy + Math.sin(arcStart + 0.55) * r;
        ctx.fillStyle = alertMode ? 'rgba(251, 113, 133, 0.4)' : 'rgba(103, 232, 249, 0.38)';
        ctx.beginPath();
        ctx.arc(dotX, dotY, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // 4. Parallax drifting starfield (+ radial hyperspace warp-burst on colony switch)
      const warp = animate ? warpBoostRef.current : 0;
      if (warp > 0) {
        warpBoostRef.current = Math.max(0, warp - dt * 1.9);
      }
      const centerX = width * 0.5;
      const centerY = height * 0.5;

      for (const s of stars) {
        if (animate) {
          if (warp > 0.02) {
            const dx = s.x - centerX;
            const dy = s.y - centerY;
            const dist = Math.hypot(dx, dy) || 1;
            const push = (260 + 420 * s.z) * warp * dt;
            s.x += (dx / dist) * push;
            s.y += (dy / dist) * push;
            if (s.x < -20 || s.x > width + 20 || s.y < -20 || s.y > height + 20) {
              s.x = centerX + (Math.random() - 0.5) * width * 0.35;
              s.y = centerY + (Math.random() - 0.5) * height * 0.35;
            }
          } else {
            s.x -= 5.5 * s.z * dt;
            s.y += 1.4 * s.z * dt;
            if (s.x < -12) s.x = width + 12;
            if (s.y > height + 12) s.y = -12;
          }
        }

        const px = s.x - mouseX * 18 * s.z;
        const py = s.y - mouseY * 14 * s.z;
        const twinkle = animate
          ? 0.65 + 0.35 * Math.sin(t * s.twinkleSpeed + s.twinklePhase)
          : 0.9;
        const alpha = Math.min(1, s.baseAlpha * twinkle + warp * 0.35);

        if (warp > 0.05) {
          const dx = px - centerX;
          const dy = py - centerY;
          const dist = Math.hypot(dx, dy) || 1;
          const streakLen = (18 + 52 * s.z) * warp;
          ctx.strokeStyle = `rgba(165, 243, 252, ${Math.min(0.95, alpha).toFixed(3)})`;
          ctx.lineWidth = Math.max(1, s.radius * 0.9);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - (dx / dist) * streakLen, py - (dy / dist) * streakLen);
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${s.color}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, s.radius, 0, Math.PI * 2);
          ctx.fill();

          // Subtle soft glow on nearest bright stars
          if (s.z === 1.0 && s.radius > 1.55) {
            ctx.fillStyle = `rgba(${s.color}, ${(alpha * 0.16).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(px, py, s.radius * 3.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 5. Occasional hyperspace streaks / comets
      if (animate) {
        if (now >= nextStreakAt && streaks.length < 2) {
          spawnStreak();
          nextStreakAt = now + 4500 + Math.random() * 7500;
        }

        for (let i = streaks.length - 1; i >= 0; i--) {
          const st = streaks[i];
          st.life += dt;
          st.x += st.vx * dt;
          st.y += st.vy * dt;

          const progress = st.life / st.maxLife;
          if (progress >= 1) {
            streaks.splice(i, 1);
            continue;
          }

          const fade = Math.sin(progress * Math.PI);
          const speed = Math.hypot(st.vx, st.vy) || 1;
          const tailX = st.x - (st.vx / speed) * st.length;
          const tailY = st.y - (st.vy / speed) * st.length;

          const grad = ctx.createLinearGradient(st.x, st.y, tailX, tailY);
          grad.addColorStop(0, `rgba(${st.hue}, ${(0.85 * fade).toFixed(3)})`);
          grad.addColorStop(0.35, `rgba(${st.hue}, ${(0.35 * fade).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${st.hue}, 0)`);

          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(st.x, st.y);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();
        }
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      if (!document.hidden) {
        drawFrame(now, dt);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    // Always render initial frame; only loop if animated
    drawFrame(performance.now(), 0.016);
    if (animate) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [enabled, alertMode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
