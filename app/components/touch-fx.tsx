"use client";

import { useEffect, useRef } from "react";

type Particle = { x:number; y:number; vx:number; vy:number; life:number; size:number };

export default function TouchFx() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0, height = 0, raf = 0;
    let particles: Particle[] = [];
    let lastTrail = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth; height = window.innerHeight;
      canvas.width = Math.floor(width*dpr); canvas.height = Math.floor(height*dpr);
      canvas.style.width = width+"px"; canvas.style.height = height+"px";
      ctx.setTransform(dpr,0,0,dpr,0,0);
    };
    const draw = () => {
      ctx.clearRect(0,0,width,height);
      particles=particles.filter(p=>p.life>.04);
      for(const p of particles){
        p.x+=p.vx; p.y+=p.vy; p.vx*=.96; p.vy*=.96; p.life-=.025;
        ctx.globalAlpha=Math.max(0,p.life)*.72;
        ctx.fillStyle="#55ff9b"; ctx.shadowColor="#22ff77"; ctx.shadowBlur=14;
        ctx.beginPath(); ctx.arc(p.x,p.y,p.size,0,Math.PI*2); ctx.fill();
      }
      ctx.globalAlpha=1; ctx.shadowBlur=0;
      if(particles.length) raf=requestAnimationFrame(draw); else raf=0;
    };
    const onMove=(event:PointerEvent)=>{
      if(reduceMotion) return;
      const now=performance.now();
      if(now-lastTrail<12)return;
      lastTrail=now;
      const count=event.pointerType==="touch"?3:2;
      for(let i=0;i<count;i++){
        particles.push({
          x:event.clientX+(Math.random()-.5)*7,
          y:event.clientY+(Math.random()-.5)*7,
          vx:(Math.random()-.5)*.65,
          vy:(Math.random()-.5)*.65,
          life:.9+Math.random()*.1,
          size:1.2+Math.random()*1.8
        });
      }
      if(particles.length>180) particles=particles.slice(-180);
      if(!raf) raf=requestAnimationFrame(draw);
    };
    resize();
    window.addEventListener("resize",resize);
    window.addEventListener("pointermove",onMove,{passive:true});
    return ()=>{
      window.removeEventListener("resize",resize);
      window.removeEventListener("pointermove",onMove);
      cancelAnimationFrame(raf);
    };
  },[]);

  return <canvas ref={canvasRef} className="touch-fx" aria-hidden="true" />;
}
