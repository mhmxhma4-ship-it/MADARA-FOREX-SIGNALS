"use client";

import { useEffect, useRef } from "react";

export default function MatrixRain() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const glyphs = "アイウエオカキクケコサシスセソタチツテトナニヌネノ012345789ABCDEFGHIJKLMNOPQRSTUVWXYZ$#%";
    let width = 0;
    let height = 0;
    let columns = 0;
    let drops: number[] = [];
    let frame = 0;
    let animation = 0;
    const fontSize = 14;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      columns = Math.ceil(width / fontSize);
      drops = Array.from({ length: columns }, () => Math.random() * -80);
      context.fillStyle = "#030605";
      context.fillRect(0, 0, width, height);
    };

    const draw = () => {
      frame++;
      if (frame % 2 !== 0 && !reduced) {
        animation = requestAnimationFrame(draw);
        return;
      }
      context.fillStyle = "rgba(3, 7, 5, 0.105)";
      context.fillRect(0, 0, width, height);
      context.font = fontSize + "px monospace";
      for (let i = 0; i < drops.length; i++) {
        const glyph = glyphs[Math.floor(Math.random() * glyphs.length)];
        const x = i * fontSize;
        const y = drops[i] * fontSize;
        const bright = Math.random() > 0.985;
        context.fillStyle = bright ? "rgba(186,255,203,.95)" : "rgba(28,220,105,.48)";
        context.fillText(glyph, x, y);
        if (y > height && Math.random() > 0.975) drops[i] = Math.random() * -30;
        drops[i] += reduced ? 0 : 0.42 + Math.random() * 0.38;
      }
      animation = requestAnimationFrame(draw);
    };

    resize();
    draw();
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(animation);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="matrix-rain" aria-hidden="true" />;
}
