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
    let rings: {x:number;y:number;r:number;life:number;max:number}[] = [];
    let lastTrail = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth; height = window.innerHeight;
      canvas.width = Math.floor(width*dpr); canvas.height = Math.floor(height*dpr);
      canvas.style.width = width+"px"; canvas.style.height = height+"px";
      ctx.setTransform(dpr,0,0,dpr,0,0);
    };
    const burst = (x:number,y:number, strong:boolean) => {
      const count = strong ? 24 : 5;
      for(let i=0;i<count;i++){
        const angle = Math.PI*2*i/count + Math.random()*.25;
        const speed = strong ? 1.1+Math.random()*3.2 : .35+Math.random()*1.1;
        particles.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:1,size:strong?1+Math.random()*2.2:1+Math.random()});
      }
      if(strong) rings.push({x,y,r:2,life:1,max:42+Math.random()*24});
      if(particles.length>220) particles=particles.slice(-220);
      if(rings.length>12) rings=rings.slice(-12);
      if(!raf) raf=requestAnimationFrame(draw);
    };
    const draw = () => {
      ctx.clearRect(0,0,width,height);
      particles=particles.filter(p=>p.life>.04);
      for(const p of particles){
        p.x+=p.vx; p.y+=p.vy; p.vx*=.97; p.vy*=.97; p.life-=.035;
        ctx.globalAlpha=Math.max(0,p.life)*.85;
        ctx.fillStyle="#55ff9b"; ctx.shadowColor="#22ff77"; ctx.shadowBlur=12;
        ctx.fillRect(p.x,p.y,p.size,p.size);
      }
      rings=rings.filter(r=>r.life>.03);
      for(const r of rings){
        r.r+=(r.max-r.r)*.16; r.life-=.055;
        ctx.globalAlpha=r.life*.8; ctx.strokeStyle="#65ffab"; ctx.lineWidth=1.2;
        ctx.shadowColor="#20ff78"; ctx.shadowBlur=16;
        ctx.beginPath(); ctx.arc(r.x,r.y,r.r,0,Math.PI*2); ctx.stroke();
        ctx.beginPath(); ctx.arc(r.x,r.y,Math.max(1,r.r*.58),0,Math.PI*2); ctx.stroke();
      }
      ctx.globalAlpha=1; ctx.shadowBlur=0;
      if(particles.length||rings.length) raf=requestAnimationFrame(draw); else raf=0;
    };
    const onDown=(event:PointerEvent)=>{ if(reduceMotion)return; burst(event.clientX,event.clientY,true); };
    const onMove=(event:PointerEvent)=>{
      if(reduceMotion || event.pointerType==="touch") return;
      const now=performance.now();
      if(now-lastTrail<24)return;
      lastTrail=now; burst(event.clientX,event.clientY,false);
    };
    resize();
    window.addEventListener("resize",resize);
    window.addEventListener("pointerdown",onDown,{passive:true});
    window.addEventListener("pointermove",onMove,{passive:true});
    return ()=>{
      window.removeEventListener("resize",resize);
      window.removeEventListener("pointerdown",onDown);
      window.removeEventListener("pointermove",onMove);
      cancelAnimationFrame(raf);
    };
  },[]);

  return <canvas ref={canvasRef} className="touch-fx" aria-hidden="true" />;
}
