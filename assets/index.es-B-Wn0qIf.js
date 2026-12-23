import{r as W,j as K}from"./vendor-react-BkX59V6x.js";import"./vite-runtime-3BNxX5Sv.js";function Xe(e){const t=e.trim(),a=t.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);if(a){const i=a[1].length===3?a[1].split("").map(s=>s+s).join(""):a[1];return[parseInt(i.slice(0,2),16),parseInt(i.slice(2,4),16),parseInt(i.slice(4,6),16)]}const n=t.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);return n?[Math.round(+n[1]),Math.round(+n[2]),Math.round(+n[3])]:null}function Br(e){const t=Xe(e);return t?`rgb(${t[0]}, ${t[1]}, ${t[2]})`:null}function ft(e){const t=Xe(e);return t?`${t[0]}, ${t[1]}, ${t[2]}`:null}const qr={dark:{strokeOpacity:1.16,innerOpacity:.47,bloomOpacity:.89,innerShadow:"rgba(255, 255, 255, 0.1)",saturation:1.2,brightness:1.1},light:{strokeOpacity:1.2,innerOpacity:.85,bloomOpacity:.5,innerShadow:"rgba(0, 0, 0, 0.08)",saturation:1.6,brightness:.95,hueRange:40,hueDuration:8.5,hueBase:5,strength:.8,bandStrength:1.7}},ne=[{x:0,w:74,h:46,band:0},{x:-36,w:54,h:40,band:1},{x:36,w:54,h:40,band:1},{x:-72,w:48,h:32,band:2},{x:72,w:48,h:32,band:2},{x:-108,w:42,h:26,band:1},{x:108,w:42,h:26,band:1}],Ir=36,Vr=Ir*ne.length,Sn={colorful:{dark:["rgb(255, 70, 120)","rgb(60, 190, 255)","rgb(175, 70, 255)","rgb(60, 220, 130)","rgb(255, 150, 40)","rgb(90, 100, 255)","rgb(40, 200, 190)"],light:["rgb(255, 201, 21)","rgb(126, 196, 255)","rgb(180, 40, 230)","rgb(235, 100, 160)","rgb(255, 176, 122)","rgb(154, 160, 255)","rgb(127, 217, 238)"]},mono:{dark:["rgb(215, 215, 215)","rgb(180, 180, 180)","rgb(190, 190, 190)","rgb(160, 160, 160)","rgb(170, 170, 170)","rgb(150, 150, 150)","rgb(155, 155, 155)"],light:["rgb(60, 60, 60)","rgb(90, 90, 90)","rgb(85, 85, 85)","rgb(110, 110, 110)","rgb(105, 105, 105)","rgb(125, 125, 125)","rgb(120, 120, 120)"]},ocean:{dark:["rgb(80, 140, 255)","rgb(40, 200, 230)","rgb(120, 90, 255)","rgb(30, 170, 210)","rgb(160, 80, 240)","rgb(60, 110, 255)","rgb(40, 190, 180)"],light:["rgb(40, 100, 240)","rgb(20, 160, 200)","rgb(90, 60, 230)","rgb(20, 130, 180)","rgb(130, 50, 220)","rgb(40, 80, 230)","rgb(20, 150, 150)"]},sunset:{dark:["rgb(255, 110, 60)","rgb(255, 180, 40)","rgb(255, 60, 90)","rgb(255, 210, 80)","rgb(240, 70, 140)","rgb(255, 140, 50)","rgb(230, 50, 110)"],light:["rgb(235, 80, 30)","rgb(230, 150, 10)","rgb(230, 30, 70)","rgb(225, 175, 30)","rgb(215, 40, 110)","rgb(235, 110, 20)","rgb(205, 30, 90)"]},forest:{dark:["rgb(70, 220, 120)","rgb(40, 200, 180)","rgb(140, 230, 80)","rgb(30, 170, 140)","rgb(190, 235, 70)","rgb(50, 190, 110)","rgb(30, 150, 120)"],light:["rgb(30, 170, 80)","rgb(20, 150, 130)","rgb(90, 180, 30)","rgb(20, 130, 100)","rgb(130, 180, 20)","rgb(30, 150, 80)","rgb(20, 120, 90)"]},candy:{dark:["rgb(255, 90, 170)","rgb(255, 120, 220)","rgb(210, 80, 255)","rgb(255, 150, 190)","rgb(180, 110, 255)","rgb(255, 70, 140)","rgb(230, 100, 240)"],light:["rgb(235, 40, 140)","rgb(230, 70, 190)","rgb(180, 40, 230)","rgb(235, 100, 160)","rgb(150, 70, 230)","rgb(230, 30, 110)","rgb(200, 60, 210)"]},ice:{dark:["rgb(150, 230, 255)","rgb(90, 200, 255)","rgb(190, 240, 255)","rgb(120, 190, 255)","rgb(160, 220, 250)","rgb(80, 170, 255)","rgb(200, 235, 255)"],light:["rgb(30, 160, 220)","rgb(20, 130, 210)","rgb(60, 180, 230)","rgb(40, 120, 220)","rgb(50, 160, 220)","rgb(20, 110, 220)","rgb(70, 170, 230)"]},gold:{dark:["rgb(255, 200, 70)","rgb(255, 170, 40)","rgb(255, 220, 110)","rgb(240, 150, 30)","rgb(255, 235, 140)","rgb(230, 160, 40)","rgb(250, 210, 90)"],light:["rgb(200, 140, 10)","rgb(190, 120, 0)","rgb(210, 160, 30)","rgb(180, 110, 0)","rgb(205, 170, 40)","rgb(175, 115, 5)","rgb(195, 150, 20)"]}};function Xr(e,t){const a=e.match(/^rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/);return a?`rgba(${a[1]}, ${a[2]}, ${a[3]}, ${t.toFixed(2)})`:e}function Gt(e,t=1){return Math.max(.5,Math.round(e*t*100)/100)}function Yr(e,t){return`calc(50% + (var(--vb-cx-${t}) + var(--vb-x${e}-${t})) * var(--vb-w-${t}) * var(--vb-z-${t}, 1))`}function Kt({id:e,colors:t,alpha:a,sw:n,sh:i,y:s,fade:o,count:r}){return(r?ne.slice(0,r):ne).map((d,l)=>{const h=a>=1?t[l%t.length]:Xr(t[l%t.length],a),u=`calc(${Math.round(d.w*n)}px * var(--vb-w-${e}) * var(--vb-z-${e}, 1))`,b=`calc(${Math.round(d.h*i)}px * var(--vb-h-${e}) * var(--vb-l${l}-${e}) * var(--vb-z-${e}, 1))`,g=`calc(100% + (${s}px + var(--vb-y${l}-${e})) * var(--vb-z-${e}, 1))`;return`radial-gradient(ellipse ${u} ${b} at ${Yr(l,e)} ${g}, ${h} 0%, transparent ${o}%)`}).join(`,
    `)}function Qa(e,t,a=1){return`
@property --vb-opacity-${e} {
  syntax: "<number>";
  initial-value: 0;
  inherits: true;
}

[data-voice-beam="${e}"] {
  position: relative;
  border-radius: ${t}px;
  overflow: hidden;
  --vb-level-${e}: 0;
  --vb-glow-${e}: 0.4;
}

[data-voice-beam="${e}"][data-active] {
  animation: vb-fade-in-${e} 0.6s ease forwards;
}

[data-voice-beam="${e}"][data-fading] {
  animation: vb-fade-out-${e} 0.5s ease forwards;
}

/* The surface — under the host's content (z 5), above its background. */
[data-voice-beam="${e}"] [data-voice-beam-surface] {
  display: none;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  pointer-events: none;
  z-index: 4;
}

/* The pixels that fly into the closing button: above the content, and not
   faded with the effect — they outlive it by their flight. */
[data-voice-beam="${e}"] [data-voice-beam-flyers] {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  /* With the surface, under the host's content (z 5): the flyers pass
     beneath the buttons' fills, as the wave does. Later in the DOM than
     the surface, so they still cross over the wave. */
  z-index: 4;
  /* The surface's strength, but not its fade: the flyers are its pixels. */
  opacity: var(--voice-strength, 1);
}

/* Opening from a button: the pixels fly out first and the wave fades in
   behind them, landing as they land. */
[data-voice-beam="${e}"][data-active][data-arriving] {
  animation-delay: 0.22s;
  animation-duration: 0.65s;
}

/* The pixel looks' halo: a small copy of the picture beneath
   it, stretched and blurred into a soft glow of its own colours. */
[data-voice-beam="${e}"] [data-voice-beam-pixel-glow] {
  display: none;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  pointer-events: none;
  z-index: 4;
  filter: blur(${Math.round(7*Math.sqrt(a)*10)/10}px) saturate(1.3);
}

[data-voice-beam="${e}"][data-active] [data-voice-beam-pixel-glow],
[data-voice-beam="${e}"][data-fading] [data-voice-beam-pixel-glow] {
  display: block;
  opacity: calc(var(--vb-opacity-${e}, 1) * var(--voice-strength, 1) * var(--vb-pixel-glow-${e}, 0.6));
}

[data-voice-beam="${e}"][data-active] [data-voice-beam-surface],
[data-voice-beam="${e}"][data-fading] [data-voice-beam-surface] {
  display: block;
  opacity: calc(var(--vb-opacity-${e}, 1) * var(--voice-strength, 1));
}

@keyframes vb-fade-in-${e} {
  to { --vb-opacity-${e}: 1; }
}

@keyframes vb-fade-out-${e} {
  from { --vb-opacity-${e}: 1; }
  to { --vb-opacity-${e}: 0; }
}

[data-voice-beam="${e}"][data-paused] {
  animation-play-state: paused !important;
}
`}function kn(e){if(e.look==="pixel"){const{id:E}=e;return`${kn({...e,look:"glow",distortion:!1})}
${Qa(E,e.borderRadius,e.scale)}
[data-voice-beam="${E}"]::before,
[data-voice-beam="${E}"][data-active]::before,
[data-voice-beam="${E}"][data-fading]::before {
  content: none !important;
}
[data-voice-beam="${E}"][data-active]::after,
[data-voice-beam="${E}"][data-fading]::after {
  z-index: 4;
}
`}if(e.look==="surface")return Qa(e.id,e.borderRadius,e.scale);const{id:t,borderRadius:a,borderWidth:n,strokeOpacity:i,innerOpacity:s,bloomOpacity:o,innerShadow:r,colorVariant:d,colors:l,brightness:h,saturation:u,theme:b,hueBase:g=0,glowSize:f=1,glowWidth:T=1,glowHeight:c=1,strokeScale:p=1,innerScale:w=1,innerHeight:$=1,bloomScale:M=1,bloomHeight:F=1,coreSize:D=1,coreLight:H=0,coreLightWidth:Y=1,coreLightHeight:V=1,rangeWidth:y=1,rangeHeight:m=1,softness:v=1,distortion:C=!1,scale:S=1}=e,P=Math.round(28*S*10)/10,ee=Math.round(9*S*10)/10,N=Math.max(0,a-n),z=Math.round(Math.max(40,Math.min(95,70*v))),X=E=>T*E,R=E=>c*E,I=E=>Math.round(E*10)/10,O=`var(--vb-z-${t}, 1)`,L=E=>`calc(${I(E)}px * ${O})`,te=b==="dark",x=Sn[d][te?"dark":"light"].map((E,_)=>{const re=l?.[_];return re&&Br(re)||E}),k=d==="mono"?.6:1,Q=(i*k).toFixed(2),U=(s*k).toFixed(2),j=(o*k).toFixed(2),ae=h.toFixed(2),J=u.toFixed(2),de=`hue-rotate(calc(var(--voice-hue-base, ${g}deg) + var(--vb-hue-${t})))`,Ae=C?` url(#vb-distort-${t})`:"",Ke=`filter: ${de} brightness(${ae}) saturate(${J});`,Tt=`filter: ${de} brightness(${ae}) saturate(${J})${Ae};`,Pt=`filter: blur(${L(Gt(10,f))}) ${de} brightness(${ae}) saturate(${J});`,Ft=`filter: blur(${L(Gt(10,f))}) ${de} brightness(${ae}) saturate(${J})${Ae};`,Te=`calc(50% + var(--vb-cx-${t}) * var(--vb-w-${t}) * ${O})`,Ue=`calc(100% + (2px + var(--vb-cy-${t})) * ${O})`,zt=te?`radial-gradient(ellipse calc(${I(30*D)}px * var(--vb-w-${t}) * ${O}) calc(${I(30*D)}px * var(--vb-h-${t}) * ${O}) at ${Te} ${Ue}, rgba(255, 255, 255, 0.45) 0%, rgba(255, 255, 255, 0.14) 30%, transparent 65%)`:`radial-gradient(ellipse calc(${I(40*D)}px * var(--vb-w-${t}) * ${O}) calc(${I(30*D)}px * var(--vb-h-${t}) * ${O}) at ${Te} ${Ue}, rgba(0, 0, 0, 0.55) 0%, rgba(0, 0, 0, 0.22) 35%, transparent 70%)`,Wt=Kt({id:t,colors:x,alpha:1,sw:X(p),sh:R(p),y:2,fade:z}),Ot=Kt({id:t,colors:x,alpha:.46,sw:X(.9*w),sh:R(.9*w*$),y:0,fade:z}),Lt=Kt({id:t,colors:x,alpha:te?.9:.7,sw:X(1.15*M),sh:R(1.5*M*F),y:0,fade:Math.min(95,z+2)}),ge=(E,_,re,fe=0)=>`radial-gradient(ellipse calc(${I(E*y)}px * var(--vb-w-${t}) * var(--vb-mw-${t}) * ${O}) calc((${I(_*m)}px * var(--vb-h-${t}) + var(--vb-bh-${t})) * ${O}) at ${Te} calc(100% + var(--vb-cy-${t}) * ${O}), white 0%, rgba(255, 255, 255, 0.5) ${re}%${fe>0?`, rgba(255, 255, 255, ${fe}) 85%`:""}, transparent 100%)`,Pe=(E,_)=>`opacity: calc(var(--vb-opacity-${t}, 1) * var(--vb-glow-${t}) * ${_} * var(--voice-${E}-opacity, 1) * var(--voice-strength, 1));`,Je=(E,_,re,fe)=>`${E} {
  ${_}
  position: absolute;
  inset: 0;
  border-radius: ${L(a)};
  background: ${Ot};
  box-shadow: inset 0 0 ${L(ee)} 1px ${r};
  -webkit-mask-image:
    ${ge(170,64,45,.3)},
    linear-gradient(white, transparent ${L(P)}, transparent calc(100% - ${P}px * ${O}), white),
    linear-gradient(to right, white, transparent ${L(P)}, transparent calc(100% - ${P}px * ${O}), white);
  -webkit-mask-composite: source-in, source-over;
  mask-image:
    ${ge(170,64,45,.3)},
    linear-gradient(white, transparent ${L(P)}, transparent calc(100% - ${P}px * ${O}), white),
    linear-gradient(to right, white, transparent ${L(P)}, transparent calc(100% - ${P}px * ${O}), white);
  mask-composite: intersect, add;
  pointer-events: none;
  /* Its own compositing layer: WebKit otherwise re-rasterizes the
     filtered layer into the parent every frame on the CPU (a phone-sized
     host runs at a sixth of the frame rate without this). */
  will-change: transform;
  z-index: 1;
  ${re}
  ${Pe("inner",U)}
  ${fe}
}`;return`
@property --vb-opacity-${t} {
  syntax: "<number>";
  initial-value: 0;
  inherits: true;
}

[data-voice-beam="${t}"] {
  position: relative;
  border-radius: ${a}px;
  overflow: hidden;
  --vb-h-${t}: 0.8;
  --vb-w-${t}: 1;
${ne.map((E,_)=>`  --vb-x${_}-${t}: ${E.x}px;
  --vb-l${_}-${t}: 1;
  --vb-y${_}-${t}: 0px;`).join(`
`)}
  --vb-glow-${t}: 0.4;
  --vb-z-${t}: 1;
  --vb-cx-${t}: 0px;
  --vb-cy-${t}: 0px;
  --vb-bh-${t}: 0px;
  --vb-bendA-${t}: 0;
  --vb-mw-${t}: 1;
  --vb-hue-${t}: 0deg;
  --vb-level-${t}: 0;
}

[data-voice-beam="${t}"][data-active] {
  animation: vb-fade-in-${t} 0.6s ease forwards;
}

[data-voice-beam="${t}"][data-fading] {
  animation: vb-fade-out-${t} 0.5s ease forwards;
}

/* Stroke — the colours painted into the 1px edge ring, masked to the centred ellipse. */
[data-voice-beam="${t}"][data-active]::after,
[data-voice-beam="${t}"][data-fading]::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: ${L(N)};
  padding: ${L(n)};
  clip-path: inset(0 round ${L(a)});
  background:
    ${zt},
    ${Wt};
  -webkit-mask:
    ${ge(170,64,45)},
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  -webkit-mask-composite: source-in, xor;
  mask:
    ${ge(170,64,45)},
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  mask-composite: intersect, exclude;
  pointer-events: none;
  /* Its own compositing layer: WebKit otherwise re-rasterizes the
     filtered layer into the parent every frame on the CPU (a phone-sized
     host runs at a sixth of the frame rate without this). */
  will-change: transform;
  z-index: 2;
  ${Pe("stroke",Q)}
  ${Ke}
}

/* Inner glow — soft light inside the element, faded off at the corners.
   With distortion on, this copy is clipped to ABOVE the band line (the
   polygon the driver writes each frame) and a mirror layer below carries
   the displacement filter, so only the glow under the line warps. */
${Je(`[data-voice-beam="${t}"][data-active]::before,
[data-voice-beam="${t}"][data-fading]::before`,'content: "";',C?`clip-path: var(--vb-clip-above-${t}, inset(0 round ${a}px));`:`clip-path: inset(0 round ${a}px);`,Ke)}
${C?Je(`[data-voice-beam="${t}"][data-active] [data-voice-beam-warp="inner"],
[data-voice-beam="${t}"][data-fading] [data-voice-beam-warp="inner"]`,"display: block;",`clip-path: var(--vb-clip-below-${t}, inset(0 round ${a}px));`,Tt):""}

/* Bloom — the blurred halo, tallest of the three, above the content. */
[data-voice-beam="${t}"] [data-voice-beam-bloom],
[data-voice-beam="${t}"] [data-voice-beam-warp] {
  display: none;
  position: absolute;
  inset: 0;
  border-radius: ${L(N)};
  pointer-events: none;
  /* Its own compositing layer: WebKit otherwise re-rasterizes the
     filtered layer into the parent every frame on the CPU (a phone-sized
     host runs at a sixth of the frame rate without this). */
  will-change: transform;
  opacity: 0;
}

[data-voice-beam="${t}"] [data-voice-beam-bloom],
[data-voice-beam="${t}"] [data-voice-beam-warp="bloom"] {
  -webkit-mask: ${ge(200,130,35)};
  mask: ${ge(200,130,35)};
  background: ${Lt};
  z-index: 3;
}

[data-voice-beam="${t}"][data-active] [data-voice-beam-bloom],
[data-voice-beam="${t}"][data-fading] [data-voice-beam-bloom] {
  display: block;
  clip-path: ${C?`var(--vb-clip-above-${t}, inset(0 round ${a}px))`:`inset(0 round ${a}px)`};
  ${Pe("bloom",j)}
  ${Pt}
}
${C?`
[data-voice-beam="${t}"][data-active] [data-voice-beam-warp="bloom"],
[data-voice-beam="${t}"][data-fading] [data-voice-beam-warp="bloom"] {
  display: block;
  clip-path: var(--vb-clip-below-${t}, inset(0 round ${a}px));
  ${Pe("bloom",j)}
  ${Ft}
}

/* Processing drops the distortion: the driver marks the wrapper once the
   warp has faded out, the warp layers leave the paint and the base layers
   give up their split at the band line. */
[data-voice-beam="${t}"][data-voice-warp="off"]::before,
[data-voice-beam="${t}"][data-voice-warp="off"] [data-voice-beam-bloom] {
  clip-path: inset(0 round ${a}px);
}

[data-voice-beam="${t}"][data-voice-warp="off"] [data-voice-beam-warp] {
  display: none;
}`:""}

/* Epicentre — a soft white wash at the source, under the band line (the
   driver's clip; unclipped when no line is drawn), sitting above every
   glow layer and the band's halo so the centre reads lighter than the
   band (same z as the band canvases, painted after them). Sized by the voice like the
   other layers; off unless \`coreLight\` is set (the light theme sets it).
   Up to 1 it is the wash's opacity; past 1 the solid white core widens
   too, for a centre that stays lighter than a strong band. It follows the
   glow's presence but not \`strength\`, which would only dim it. */
${H>0?(()=>{const E=Math.max(0,Math.min(2,H-1)),_=Math.min(1,E),re=Math.max(0,E-1),fe=1+.3*E,Et=I(45*_+27*re),Ht=I(40+25*_+15*re),Rt=Math.min(1,.55+.35*_+.1*re).toFixed(2),Dt=I(72+14*_+8*re);return`[data-voice-beam="${t}"] [data-voice-beam-core] {
  display: none;
  position: absolute;
  inset: 0;
  border-radius: ${L(N)};
  overflow: hidden;
  pointer-events: none;
  /* Its own compositing layer: WebKit otherwise re-rasterizes the
     filtered layer into the parent every frame on the CPU (a phone-sized
     host runs at a sixth of the frame rate without this). */
  will-change: transform;
  /* The blur sits on this wrapper and the band-line clip on the child,
     so the cut edge is blurred too rather than left hard. */
  filter: blur(${L(Gt(8,f))});
  z-index: 4;
}

[data-voice-beam="${t}"] [data-voice-beam-core] > div {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse calc(${I(120*Y*fe*S)}px * var(--vb-w-${t}) * ${O}) calc((${I(70*V*fe*S)}px * var(--vb-h-${t}) + var(--vb-bh-${t})) * ${O}) at ${Te} calc(100% + var(--vb-cy-${t}) * ${O}), white 0%, white ${Et}%, rgba(255, 255, 255, ${Rt}) ${Ht}%, transparent ${Dt}%);
  clip-path: var(--vb-clip-below-${t}, none);
}

[data-voice-beam="${t}"][data-active] [data-voice-beam-core],
[data-voice-beam="${t}"][data-fading] [data-voice-beam-core] {
  display: block;
  opacity: calc(var(--vb-opacity-${t}, 1) * min(1, var(--vb-glow-${t}) * ${Math.min(1,H).toFixed(2)} * ${(1.6+1.4*E).toFixed(2)}) * var(--voice-core-light-opacity, 1));
}
`})():""}
/* Band — the canvas the driver draws the bend's contour on: an organic
   bell with chromatic fringes. Fades with the root, follows the strength
   and turns with the hue drift like the other layers. */
[data-voice-beam="${t}"] [data-voice-beam-band],
[data-voice-beam="${t}"] [data-voice-beam-band-halo] {
  display: none;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  /* Its own compositing layer: WebKit otherwise re-rasterizes the
     filtered layer into the parent every frame on the CPU (a phone-sized
     host runs at a sixth of the frame rate without this). */
  will-change: transform;
  z-index: 4;
}

[data-voice-beam="${t}"][data-active] [data-voice-beam-band],
[data-voice-beam="${t}"][data-fading] [data-voice-beam-band],
[data-voice-beam="${t}"][data-active] [data-voice-beam-band-halo],
[data-voice-beam="${t}"][data-fading] [data-voice-beam-band-halo] {
  display: block;
  opacity: calc(var(--vb-opacity-${t}, 1) * var(--voice-band-opacity, 1) * var(--voice-strength, 1));
  /* The blur vars are 0 where the canvas blurs its own strokes; where the
     2D context has no filter (WebKit) the driver sets them and the layers
     are blurred here instead — the ridge on the band canvas, its wider
     halo on the canvas beneath. */
  filter: blur(var(--vb-band-blur-${t}, 0px)) ${de} brightness(${ae}) saturate(${J});
}

[data-voice-beam="${t}"][data-active] [data-voice-beam-band-halo],
[data-voice-beam="${t}"][data-fading] [data-voice-beam-band-halo] {
  filter: blur(var(--vb-band-halo-blur-${t}, 0px)) ${de} brightness(${ae}) saturate(${J});
}

/* Resolution. The soft layers — inner light and its warp mirror, bloom and
   its mirror, the epicentre — are rastered at half size and scaled back
   up by the compositor: the box is halved, every length inside rides the
   layer's factor \`--vb-z\` at 0.5 (the driver also writes the band-line
   clips at half scale), and the will-change transform is rastered
   pre-scale where the engine does that (Chromium, Safari 18). For blurred
   gradients that is the same picture at a quarter of the raster and
   filter work, which is what a phone at 3x runs out of. The 1px stroke
   stays full-res on every screen: at half size it is half a CSS pixel,
   which a 3x phone rasters into a faint smear instead of the hairline,
   and the layer is cheap (no blur). The component sets
   \`data-voice-halfres\`. */
[data-voice-beam="${t}"][data-voice-halfres]::before,
[data-voice-beam="${t}"][data-voice-halfres] [data-voice-beam-warp],
[data-voice-beam="${t}"][data-voice-halfres] [data-voice-beam-bloom],
[data-voice-beam="${t}"][data-voice-halfres] [data-voice-beam-core] {
  --vb-z-${t}: 0.5;
  inset: auto;
  left: 0;
  top: 0;
  width: 50%;
  height: 50%;
  transform: translateZ(0) scale(2);
  transform-origin: 0 0;
}
${C?`[data-voice-beam="${t}"][data-voice-halfres][data-active]::before,
[data-voice-beam="${t}"][data-voice-halfres][data-fading]::before,
[data-voice-beam="${t}"][data-voice-halfres][data-active] [data-voice-beam-bloom],
[data-voice-beam="${t}"][data-voice-halfres][data-fading] [data-voice-beam-bloom] {
  clip-path: var(--vb-clip-above-z-${t}, inset(0 round ${L(a)}));
}
[data-voice-beam="${t}"][data-voice-halfres][data-active] [data-voice-beam-warp],
[data-voice-beam="${t}"][data-voice-halfres][data-fading] [data-voice-beam-warp] {
  clip-path: var(--vb-clip-below-z-${t}, inset(0 round ${L(a)}));
}
/* Processing (warp off): the mirrors are gone, so the base layers paint
   the whole box again — this must outweigh the split above. */
[data-voice-beam="${t}"][data-voice-halfres][data-voice-warp="off"]::before,
[data-voice-beam="${t}"][data-voice-halfres][data-voice-warp="off"] [data-voice-beam-bloom] {
  clip-path: inset(0 round ${L(a)});
}`:`[data-voice-beam="${t}"][data-voice-halfres][data-active]::before,
[data-voice-beam="${t}"][data-voice-halfres][data-fading]::before,
[data-voice-beam="${t}"][data-voice-halfres][data-active] [data-voice-beam-bloom],
[data-voice-beam="${t}"][data-voice-halfres][data-fading] [data-voice-beam-bloom] {
  clip-path: inset(0 round ${L(a)});
}`}
[data-voice-beam="${t}"][data-voice-halfres] [data-voice-beam-core] > div {
  clip-path: var(--vb-clip-below-z-${t}, none);
}
@keyframes vb-fade-in-${t} {
  to { --vb-opacity-${t}: 1; }
}

@keyframes vb-fade-out-${t} {
  from { --vb-opacity-${t}: 1; }
  to { --vb-opacity-${t}: 0; }
}

[data-voice-beam="${t}"][data-paused],
[data-voice-beam="${t}"][data-paused]::after,
[data-voice-beam="${t}"][data-paused]::before,
[data-voice-beam="${t}"][data-paused] [data-voice-beam-bloom] {
  animation-play-state: paused !important;
}
`}let Ie=null;function Cn(){if(typeof window>"u")return null;const e=window;return e.AudioContext??e.webkitAudioContext??null}function $o(){return Cn()!=null}function An(){const e=Cn();return e?(Ie||(Ie=new e),Ie.state==="suspended"&&Ie.resume().catch(()=>{}),Ie):null}const Ut=new WeakMap;function Gr(e){const t=An();if(!t||e.getAudioTracks().length===0)return null;let a=Ut.get(e);a||(a={node:t.createMediaStreamSource(e),refs:0},Ut.set(e,a)),a.refs+=1;const n=t.createAnalyser();n.fftSize=1024,n.smoothingTimeConstant=.5,a.node.connect(n);let i=!1;return{analyser:n,release:()=>{if(!i){i=!0;try{a.node.disconnect(n)}catch{}if(a.refs-=1,a.refs<=0){try{a.node.disconnect()}catch{}Ut.delete(e)}}}}}const Tn=2,Kr=3.2,we=6;function la(e,t){let a=Math.imul(e,668265261)^Math.imul(t,374761393);return a=Math.imul(a^a>>>15,2246822507),a^=a>>>13,(a>>>0)/4294967296}const Pn=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5].map(e=>(e+.5)/16),_a=4,Ur=.16,St=new WeakMap;function Fn(e){const t=St.get(e.canvas);if(!t)return null;const a=performance.now(),n=new Set;return t.forEach((i,s)=>{a>i?t.delete(s):n.add(s)}),t.size||St.delete(e.canvas),n.size?n:null}function zn(e,t,a){let n=St.get(e.canvas);n||St.set(e.canvas,n=new Map),n.set(t,Math.max(n.get(t)??0,a))}function _t(e,t,a,n,i,s,o=-1){if(e.litN>=e.litX.length){const d=Math.max(1024,e.litX.length*2),l=(h,u)=>{const b=u(d);return b.set(h),b};e.litX=l(e.litX,h=>new Float32Array(h)),e.litY=l(e.litY,h=>new Float32Array(h)),e.litS=l(e.litS,h=>new Float32Array(h)),e.litV=l(e.litV,h=>new Float32Array(h)),e.litC=l(e.litC,h=>new Int32Array(h)),e.litM=l(e.litM,h=>new Int32Array(h))}const r=e.litN++;e.litX[r]=t,e.litY[r]=a,e.litS[r]=n,e.litV[r]=i,e.litC[r]=s,e.litM[r]=o}const Jr=140,Qr=16,Za=.95,_r=170,Zr=13;function ei(e,t){const a=e.getContext("2d");if(!a)return null;const n=t?.getContext("2d")??null,i=new Float32Array(0);return{canvas:e,ctx:a,glowCanvas:n?t:null,glowCtx:n,magnetKey:"",mx:i,my:i,mvx:i,mvy:i,litX:i,litY:i,litS:i,litV:i,litC:new Int32Array(0),litM:new Int32Array(0),litN:0,dust:i,dustC:new Int32Array(0),dustCols:0,dustAny:!1,travelX:NaN,travelV:0}}const ce=ne.length,vt=new Float32Array(ce*3),Wn=new Float32Array(ce),On=new Float32Array(ce),ti=new Float32Array(ce),sa=new Float32Array(ce),en=.62,Jt=1.35,wt=new Float32Array(9);let Zt=0,Ln=1,Ce=new Float32Array(0),Re=0,De=0,kt=1,Ct=0,En=.18,he=0;const ue=new Float32Array(3),Ye=new Map;let Hn=()=>"";const ai=.12,ni=2,tn=.6,ri=2.5;function Rn(e){const t=e*Math.PI/180,a=Math.cos(t),n=Math.sin(t);return[.213+a*.787-n*.213,.715-a*.715-n*.715,.072-a*.072+n*.928,.213-a*.213+n*.143,.715+a*.285+n*.14,.072-a*.072-n*.283,.213-a*.213-n*.787,.715-a*.715+n*.715,.072+a*.928+n*.072]}function Dn(e){return[.213+.787*e,.715-.715*e,.072-.072*e,.213-.213*e,.715+.285*e,.072-.072*e,.213-.213*e,.715-.715*e,.072+.928*e]}function At(e,t,a,n,i,s){i[s]=Math.min(1,Math.max(0,e[0]*t+e[1]*a+e[2]*n)),i[s+1]=Math.min(1,Math.max(0,e[3]*t+e[4]*a+e[5]*n)),i[s+2]=Math.min(1,Math.max(0,e[6]*t+e[7]*a+e[8]*n))}function ii(e,t){De=0;const a=t.band;if(!a||a.length<2||e.bandWidth<=0||(De=Math.min(1,.6*e.bandStrength*t.bandAlpha)*.85,De<=.004))return;Ce.length<a.length&&(Ce=new Float32Array(a.length)),Re=a.length,Zt=a[0][0],Ln=(a[a.length-1][0]-Zt)/(a.length-1)||1;for(let d=0;d<a.length;d++)Ce[d]=a[d][1];kt=Math.max(.9,1.5*e.bandWidth*(1+.35*t.level)),Ct=t.bandSplit*.55,En=e.bandTail>0?.015:.18;const n=Rn(t.hue),i=Dn(e.saturation),s=e.layers.brightness,o=new Float32Array(3),r=[e.bandColors.core,e.bandColors.above,e.bandColors.below];for(let d=0;d<3;d++){const[l,h,u]=r[d].split(",").map(b=>Number(b)/255);At(n,l,h,u,o,0),At(i,Math.min(1,o[0]*s),Math.min(1,o[1]*s),Math.min(1,o[2]*s),wt,d*3)}}function oi(e,t){const a=Rn(t),n=Dn(e.saturation),i=e.layers.brightness,s=new Float32Array(3);for(let o=0;o<ce;o++){const[r,d,l]=e.palette[o%e.palette.length];At(a,r/255,d/255,l/255,s,0),At(n,Math.min(1,s[0]*i),Math.min(1,s[1]*i),Math.min(1,s[2]*i),vt,o*3)}}let xt=0,ke=0,Nn=0,jn=1;const li=.5;let ea=0,Bn=0,qn=0;function In(e){if(ea<=0)return 1;const t=(e-Bn)*qn;return 1+ea*t*t}function yt(e,t,a,n){let i=1;const s=In(e);for(let o=0;o<ce;o++){const r=(e-a.lobeX[o])*Wn[o],d=(t-(a.ch+a.lobeY[o]))*On[o]*s,l=r*r+d*d,h=Math.sqrt(l)/n,u=h<1?1-h:0;ti[o]=u,sa[o]=a.lobeL[o]>.01?Math.exp(-l/(en*en))*Math.min(1,a.lobeL[o]):0,i*=1-u*.92}return 1-i}function Vn(e,t,a,n,i,s){let o=e,r=1;if(ke!==0){const b=Math.abs(ke)*li,g=xt+ke*Nn*.85,f=(e-g)*ke;let T,c;f>0?(T=xt+ke*f*4,c=1):(T=xt,c=Math.pow(Math.max(0,1+f/jn),1.35)),o=e+(T-e)*b,r=1+(c-1)*b}si(o,t),r<1&&(he*=r,ue[0]*=r,ue[1]*=r,ue[2]*=r);const d=(o-a.beamX)/i,l=(t-(a.ch+a.cy))/s*In(o),h=Math.sqrt(d*d+l*l);if(h>=1)return 0;const u=h<.45?1-.5*h/.45:.5*(1-(h-.45)/.55);return yt(o,t,a,n)*u*r}function si(e,t){if(he=0,ue[0]=ue[1]=ue[2]=0,De<=.004||Re<2)return;const a=(e-Zt)/Ln;if(a<0||a>Re-1)return;const n=Math.min(Re-2,Math.floor(a)),i=Ce[n]+(Ce[n+1]-Ce[n])*(a-n),s=a/(Re-1),o=Math.min(1,Math.min(s,1-s)/En),r=De*o;if(r<=.004)return;const d=1/(kt*kt),l=t-i,h=t-(i-Ct),u=t-(i+Ct),b=Math.exp(-l*l*d),g=Math.exp(-h*h*d)*.6,f=Math.exp(-u*u*d)*.6;ue[0]=b*r,ue[1]=g*r,ue[2]=f*r,he=Math.min(1,Math.max(b,g,f)*r)}const le=new Float32Array(3);function Xn(){let e=0,t=0,a=0,n=0;for(let s=0;s<ce;s++){const o=sa[s];e+=o,t+=vt[s*3]*o,a+=vt[s*3+1]*o,n+=vt[s*3+2]*o}for(let s=0;s<3;s++){const o=ue[s]*ri;o<=0||(e+=o,t+=wt[s*3]*o,a+=wt[s*3+1]*o,n+=wt[s*3+2]*o)}if(e<=1e-6)return!1;t/=e,a/=e,n/=e;const i=.2126*t+.7152*a+.0722*n;return le[0]=Math.min(1,Math.max(0,i+(t-i)*Jt)),le[1]=Math.min(1,Math.max(0,i+(a-i)*Jt)),le[2]=Math.min(1,Math.max(0,i+(n-i)*Jt)),!0}function ci(e,t,a){var n;ca.set(e.canvas,e);const{cw:i,ch:s}=a,o=Math.min(Tn,typeof window<"u"&&window.devicePixelRatio||1),r=Math.round(i*o),d=Math.round(s*o),{canvas:l,ctx:h}=e;(l.width!==r||l.height!==d)&&(l.width=r,l.height=d),h.setTransform(o,0,0,o,0,0),h.clearRect(0,0,i,s),oi(t,a.hue),ii(t,a);const u=t.layers,b=u.glowWidth*1.15*u.bloomScale,g=u.glowHeight*1.5*u.bloomScale*u.bloomHeight;for(let m=0;m<ce;m++){const v=ne[m];Wn[m]=1/Math.max(1,Math.round(v.w*b)*a.w),On[m]=1/Math.max(1,Math.round(v.h*g)*a.h*Math.max(.02,a.lobeL[m]))}const f=Math.max(40,Math.min(95,70*u.softness))/100,T=Math.max(1,170*t.rangeWidth*a.w*a.maskWidth),c=Math.max(1,64*t.rangeHeight*a.h+a.lift),p=Math.min(1,a.glow*1.15);ea=Math.max(0,t.pixelDome)*2.2,Bn=i/2,qn=2/Math.max(1,i);let w=0,$=0;for(let m=0;m<ce;m++)w+=a.lobeL[m],$+=a.lobeX[m]*a.lobeL[m];const M=w>1e-4?$/w:i/2,F=Math.max(0,a.dt);if(e.travelX===e.travelX&&F>0){const m=(M-e.travelX)/F;e.travelV+=(m-e.travelV)*(1-Math.exp(-F/.08))}e.travelX=M;const D=a.gather??0;if(xt=M,ke=D>.02&&!t.reducedMotion?Math.max(-1,Math.min(1,e.travelV/(i*.33)))*D:0,ke!==0){let m=0;for(let P=0;P<ce;P++)m+=a.lobeY[P]*a.lobeL[P];const v=a.ch+(w>1e-4?m/w:0),C=yt(M,v,a,f);let S=8;if(C>.01)for(let P=4;P<i/2&&!(yt(M+P,v,a,f)+yt(M-P,v,a,f)<C);P+=4)S=P;Nn=S,jn=Math.max(24,S*3.2)}let H=Math.max(0,a.ch+a.cy-c);if(De>.004)for(let m=0;m<Re;m++)H=Math.min(H,Ce[m]-3*kt-Ct);H=Math.max(0,H);const Y=((n=t.lookPlugin)==null?void 0:n.kind)==="pixel"?t.lookPlugin:null;Y?Y.paint(ui(e,h,t,a,f,T,c,p,H)):hi(e,h,t,a,f,T,c,p,H);const{glowCanvas:V,glowCtx:y}=e;if(V&&y){const m=Math.max(1,Math.ceil(i/_a)),v=Math.max(1,Math.ceil(s/_a));if((V.width!==m||V.height!==v)&&(V.width=m,V.height=v),y.clearRect(0,0,m,v),t.pixelGlow>0){if(y.imageSmoothingEnabled=!0,y.imageSmoothingQuality="high",y.drawImage(l,0,0,m,v),Y){const C=Math.max(1,Math.min(4,Math.round(Y.halo??1)));if(C>1){y.globalCompositeOperation="lighter";for(let S=1;S<C;S++)y.drawImage(l,0,0,m,v);y.globalCompositeOperation="source-over"}}else if(Ye.size){y.save(),y.setTransform(m/i,0,0,v/s,0,0),y.globalCompositeOperation="lighter";for(let C=0;C<ni;C++)Ye.forEach((S,P)=>{y.fillStyle=Hn(P),y.fill(S)});y.restore()}}}}const di=.3;function Yn(e,t,a,n,i){const s=t*a;if(e.dust.length!==s||e.dustCols!==t){e.dust=new Float32Array(s),e.dustC=new Int32Array(s),e.dustCols=t,e.dustAny=!1;return}if(!e.dustAny||n<=0)return;const o=i>0?Math.exp(-n/i):0,r=e.dust;let d=!1;for(let l=0;l<s;l++)r[l]<=0||(r[l]*=o,r[l]<.02?r[l]=0:d=!0);e.dustAny=d}function Gn(e,t,a,n,i){if(n<=.05||a<di)return;const s=Math.min(1,a*n);s>e.dust[t]&&(e.dust[t]=s,e.dustC[t]=i,e.dustAny=!0)}function ta(e,t,a,n,i,s,o,r){const d=t.dust[a];if(!(d>0))return!1;const l=.22+.78*la(n+17,i+31);if(d<l)return!1;const h=Math.min(1,(d-l)*5)*.9,u=t.dustC[a];return e.fillStyle=`rgba(${u>>16&255},${u>>8&255},${u&255},${h.toFixed(3)})`,e.fillRect(s-r/2,o-r/2,r,r),!0}function Kn(e,t,a,n,i,s,o,r){const d=t.reducedMotion?0:Math.max(0,Math.min(1,t.pixelMagnet)),l=`${n}x${i}@${s.toFixed(2)}`;e.magnetKey!==l&&(e.magnetKey=l,e.mx=new Float32Array(n*i),e.my=new Float32Array(n*i),e.mvx=new Float32Array(n*i),e.mvy=new Float32Array(n*i));const h=Math.sqrt(Math.max(.05,t.scale)),u=Jr*h*(.55+.45*d),b=a.pointer&&d>0?a.pointer.x:NaN,g=a.pointer&&d>0?a.pointer.y:NaN;if(na.clear(),b===b){const c=Math.max(1,Math.round(Qr*d)),p=[];for(let w=0;w<e.litN;w++){const $=e.litM[w];if($<0||$>=n*i)continue;const M=o+($%n+.5)*s,F=r+(Math.floor($/n)+.5)*s,D=Math.hypot(b-M,g-F);D>u||(p.length<c?(p.push([D,$]),p.sort((H,Y)=>H[0]-Y[0])):D<p[c-1][0]&&(p[c-1]=[D,$],p.sort((H,Y)=>H[0]-Y[0])))}for(let w=0;w<p.length;w++){const[$,M]=p[w],F=$/u;na.set(M,(1-F*F)*(1-.35*w/Math.max(1,p.length)))}}const f=Math.min(.05,a.dt),T=f>0?Math.max(1,Math.ceil(f/(1/120))):0;return{px:b,py:g,steps:T,h:T?f/T:0}}function Un(e,t,a,n,i,s,o){const{mx:r,my:d,mvx:l,mvy:h}=e;let u=r[a],b=d[a];const g=na.get(a)??0,f=g>0?(t.px-s)*Za*g:0,T=g>0?(t.py-o)*Za*g:0;if(t.steps&&(g>.001||u!==0||b!==0||l[a]!==0||h[a]!==0)){const c=.8+.4*la(n,i),p=_r/c,w=Zr/c;let $=l[a],M=h[a];const F=t.h;for(let D=0;D<t.steps;D++)$+=((f-u)*p-$*w)*F,M+=((T-b)*p-M*w)*F,u+=$*F,b+=M*F;g<=.001&&Math.abs(u)+Math.abs(b)<.02&&Math.abs($)+Math.abs(M)<.05&&(u=b=$=M=0),r[a]=u,d[a]=b,l[a]=$,h[a]=M}return[u,b]}function hi(e,t,a,n,i,s,o,r,d){const{cw:l,ch:h}=n,u=Kr*Math.sqrt(Math.max(.05,a.scale))*Math.max(.3,a.pixelSize),b=Math.max(1,u-Math.max(.6,u*.22)),g=Math.ceil(l/u),f=Math.ceil(h/u),T=h-f*u,c=(l-g*u)/2,p=we-1,w=new Map,$=new Map;Ye.clear();const M=b*.42,F=Kn(e,a,n,g,f,u,c,T);Yn(e,g,f,n.dt,a.pixelDust);const D=a.pixelDust>0?n.gather??0:0,H=b*.8;e.litN=0;const Y=Fn(e);for(let y=f-1;y>=0;y--){const m=T+(y+.5)*u;if(m+u<d)break;for(let v=0;v<g;v++){const C=c+(v+.5)*u,S=y*g+v,[P,ee]=Un(e,F,S,v,y,C,m),N=C+P,z=m+ee,X=1-(1-Vn(C,m,n,i,s,o)*r)*(1-he);if(X<=.004){ta(t,e,S,v,y,C,m,H);continue}const R=Math.min(1,Math.pow(X,.65)*1.15),I=Pn[(y&3)*4+(v&3)],O=R>=I*.92+.03;if(!O&&(ta(t,e,S,v,y,C,m,H)||R<.06)||!Xn())continue;const L=Math.max(0,R-.7)/.3,te=j=>Math.min(p,Math.floor((j+(1-j)*L*.6)*p+I)),x=(te(le[0])*we+te(le[1]))*we+te(le[2]);if(Y&&Y.has(S)){if(O){const j=J=>Math.round(te(J)/p*255),ae=b*(1+tn*he);_t(e,N,z,ae,Math.max(R,he),j(le[0])<<16|j(le[1])<<8|j(le[2]),S)}continue}const k=O?w:$;let Q=k.get(x);Q||(Q=new Path2D,k.set(x,Q));const U=O?b*(1+tn*he):M;if(Q.rect(N-U/2,z-U/2,U,U),O&&he>ai){let j=Ye.get(x);j||(j=new Path2D,Ye.set(x,j)),j.rect(N-U/2,z-U/2,U,U)}if(O){const j=J=>Math.round(te(J)/p*255),ae=j(le[0])<<16|j(le[1])<<8|j(le[2]);_t(e,N,z,U,Math.max(R,he),ae,S),Gn(e,S,R,D,ae)}}}const V=y=>{const m=y%we,v=Math.floor(y/we)%we,C=Math.floor(y/(we*we)),S=P=>Math.round(P/p*255);return`rgb(${S(C)},${S(v)},${S(m)})`};Hn=V,t.globalAlpha=Ur,$.forEach((y,m)=>{t.fillStyle=V(m),t.fill(y)}),t.globalAlpha=1,w.forEach((y,m)=>{t.fillStyle=V(m),t.fill(y)})}let Oe=null,aa=null,Jn=1,Qn=1,_n=1,Zn=1,an=0,nn={px:NaN,py:NaN,steps:0,h:0},Le=null;const be={ctx:null,config:null,cw:0,ch:0,top:0,lobes:sa,rgb:le,light(e,t){return 1-(1-Vn(e,t,aa,Jn,Qn,_n)*Zn)*(1-he)},blend:Xn,hash:la,bayer:(e,t)=>Pn[(t&3)*4+(e&3)],grid(e,t,a,n,i){const s=Oe,o=aa;nn=Kn(s,be.config,o,e,t,a,n,i),Yn(s,e,t,o.dt,be.config.pixelDust),an=be.config.pixelDust>0?o.gather??0:0,s.litN=0,Le=Fn(s)},pull:(e,t,a,n,i)=>Un(Oe,nn,e,t,a,n,i),away:e=>Le!==null&&Le.has(e),lit(e,t,a,n,i,s){_t(Oe,e,t,a,n,i,s),Le&&Le.has(s)||Gn(Oe,s,n,an,i)},dust:(e,t,a,n,i,s)=>ta(be.ctx,Oe,e,t,a,n,i,s)};function ui(e,t,a,n,i,s,o,r,d){return Oe=e,aa=n,Jn=i,Qn=s,_n=o,Zn=r,be.ctx=t,be.config=a,be.cw=n.cw,be.ch=n.ch,be.top=d,e.litN=0,Le=null,be}const na=new Map,er=26,ca=new WeakMap;function bi(e,t){const a=new Map,n=ca.get(e);if(!n||!t.size)return a;for(let i=0;i<n.litN;i++)t.has(n.litM[i])&&a.set(n.litM[i],i);return a}const rn=new WeakMap;function tr(e,t){const a=e.getContext("2d");if(!a||!t.length)return;let n=rn.get(e);if(n||rn.set(e,n={flyers:[],running:!1}),n.flyers.push(...t),n.running)return;n.running=!0;const i=n,s=o=>{var r;const d=e.clientWidth,l=e.clientHeight,h=Math.min(Tn,typeof window<"u"&&window.devicePixelRatio||1),u=Math.round(d*h),b=Math.round(l*h);(e.width!==u||e.height!==b)&&(e.width=u,e.height=b),a.setTransform(h,0,0,h,0,0),a.clearRect(0,0,d,l);const g=((r=i.flyers.find(c=>c.surface))==null?void 0:r.surface)??null,f=g?ca.get(g):void 0,T=g?bi(g,new Set(i.flyers.filter(c=>c.arrive).map(c=>c.cell))):new Map;i.flyers=i.flyers.filter(c=>{const p=((o-c.t0)/1e3-c.delay)/c.dur,w=c.arrive?T.get(c.cell):void 0;if(c.arrive&&f&&w!==void 0&&(c.x1=f.litX[w],c.y1=f.litY[w],c.s=Math.max(1.5,f.litS[w]),c.rgb=da(f.litC[w])),p>=1){if(!c.arrive||o>=c.hold)return!1;if(w===void 0){c.gone||(c.gone=o);const v=1-(o-c.gone)/150;if(v<=0)return!1;a.fillStyle=`rgba(${c.rgb},${v.toFixed(3)})`}else c.gone=0,a.fillStyle=`rgb(${c.rgb})`;return a.fillRect(c.x1-c.s/2,c.y1-c.s/2,c.s,c.s),!0}if(p<=0)return c.arrive||(a.fillStyle=`rgb(${c.rgb})`,a.fillRect(c.x0-c.s/2,c.y0-c.s/2,c.s,c.s)),!0;const $=v=>v*v*(2.2-1.2*v),M=c.arrive?1-$(1-p):$(p),F=v=>{const C=1-v,S=C*C*c.x0+2*C*v*c.cx+v*v*c.x1,P=C*C*c.y0+2*C*v*c.cy+v*v*c.y1;if(!c.wa)return[S,P];const ee=2*C*(c.cx-c.x0)+2*v*(c.x1-c.cx),N=2*C*(c.cy-c.y0)+2*v*(c.y1-c.cy),z=Math.hypot(ee,N)||1,X=c.wa*Math.sin(Math.PI*v)*Math.sin(2*Math.PI*c.wf*v+c.wp);return[S-N/z*X,P+ee/z*X]},[D,H]=F(M),[Y,V]=F(Math.max(0,M-.07)),y=c.s*(c.arrive?.35+.65*M:1-.65*M),m=c.arrive?Math.min(1,p/.15):p>.85?(1-p)/.15:1;return a.strokeStyle=`rgba(${c.rgb},${(.35*m).toFixed(3)})`,a.lineWidth=y*.7,a.beginPath(),a.moveTo(Y,V),a.lineTo(D,H),a.stroke(),a.fillStyle=`rgba(${c.rgb},${m.toFixed(3)})`,a.fillRect(D-y/2,H-y/2,y,y),!0}),i.flyers.length?requestAnimationFrame(s):(a.clearRect(0,0,d,l),i.running=!1)};requestAnimationFrame(s)}function ar(e,t,a){const n=e.litN,i=new Set;let s=0;for(let r=0;r<n;r++)s+=.15+e.litV[r]*e.litV[r];const o=Math.min(t,n);for(let r=0;i.size<o&&r<o*12;r++){let d=a()*s,l=0;for(;l<n-1&&(d-=.15+e.litV[l]*e.litV[l],!(d<=0));l++);i.add(l)}return[...i]}function nr(){let e=Math.random()*4294967295>>>0||2654435769;return()=>(e^=e<<13,e^=e>>>17,e^=e<<5,(e>>>0)/4294967296)}function fi(e){return{x:e.x,y:e.y+(e.h??0)*.3}}function rr(e,t,a,n){const i=fi(a),s=a.w??a.h??0;i.x+=(n()-.5)*s*.5,i.y+=(n()-.5)*(a.h??0)*.25;const o=a.y+(a.h??0)/2,r=i.x-e,d=i.y-t,l=Math.sqrt(r*r+d*d)||1;return{dist:l,ex:i.x,ey:i.y,cx:i.x-r*(.02+.4*n())+(n()-.5)*l*.22,cy:Math.max(o+4,Math.min(t,o+(t-o)*(.25+.55*n()))),wa:n()<.25?0:(n()-.5)*Math.min(18,4+l*.05)*2,wf:.6+n()*1.4,wp:n()*Math.PI*2}}const da=e=>`${e>>16&255},${e>>8&255},${e&255}`;function gi(e,t,a,n){if(n||e.litN===0)return;const i=nr(),s=performance.now(),o=ar(e,er,i),r=o.map(l=>{const h=e.litX[l],u=e.litY[l],{dist:b,cx:g,cy:f,ex:T,ey:c,wa:p,wf:w,wp:$}=rr(h,u,a,i);return{x0:h,y0:u,cx:g,cy:f,x1:T,y1:c,wa:p,wf:w,wp:$,s:Math.max(1.5,e.litS[l]),rgb:da(e.litC[l]),delay:Math.min(.22,b/2400)+i()*.14,dur:.38+Math.min(.4,b/900)+i()*.26,t0:s,arrive:!1,cell:-1,surface:null,hold:0,gone:0}});if(!r.length)return;const d=s+(Math.max(...r.map(l=>l.delay+l.dur))+.05)*1e3+600;for(const l of o)zn(e,e.litM[l],d);tr(t,r)}function pi(e,t,a,n,i){if(n||e.litN===0)return;const s=nr(),o=performance.now(),r=[];for(const d of ar(e,er,s)){const l=e.litX[d],h=e.litY[d],{dist:u,cx:b,cy:g,ex:f,ey:T,wa:c,wf:p,wp:w}=rr(l,h,a,s),$=Math.min(.08,u/4e3)+s()*.1,M=.38+Math.min(.4,u/900)+s()*.26;r.push({x0:f,y0:T,cx:b,cy:g,x1:l,y1:h,wa:c,wf:p,wp:w,s:Math.max(1.5,e.litS[d]),rgb:da(e.litC[d]),delay:$,dur:M,t0:o,arrive:!0,cell:e.litM[d],surface:e.canvas,hold:Math.max(i,o+($+M)*1e3),gone:0}),zn(e,e.litM[d],o+($+M)*1e3)}tr(t,r)}const ir={gather:0,offset:0,stretch:0,heldLevel:0,cornerFollow:0},ra=new WeakMap;function mi(e){let t=ra.get(e);return t||(t={level:0,bands:[0,0,0],phase:0,motion:{...ir},t:0,lastTs:0,warp:1,drift:0,fast:0,fastBands:[0,0,0]},ra.set(e,t)),t}const Ge=new Set,on=new Float32Array(ne.length),ln=new Float32Array(ne.length),sn=new Float32Array(ne.length),cn=new Float32Array(ne.length),dn=new Float32Array(ne.length);let Ne=null,ia=0;const vi=1e3/60-2,wi=22,xi=500,yi=4e3;let $t=0,Qt=!1,gt=!1,Ee=0,hn=0;const or=Math.PI*2,$i=5,Mi=1.7,Si=[[80,300],[300,2e3],[2e3,6e3]];function He(e){return e<0?0:e>1?1:e}function un(e,t){const a=t/2;return((e+a)%t+t)%t-a}function bn(e,t){const a=e/(t/2+4);return Math.max(0,1-a*a)}function fn(e,t){if(e<=t)return 0;const a=(e-t)/Math.max(.001,1-t);return He((1-Math.exp(-3*a))/(1-Math.exp(-3)))}function Ve(e,t,a,n,i){const s=t>e?n:i,o=1-Math.exp(-a/Math.max(.001,s));return e+(t-e)*o}const ki=2,Ci=.06,Ai=.35,Ti=.03,gn=.03,Pi=!(typeof navigator<"u"&&/AppleWebKit/.test(navigator.userAgent)&&!/Chrome\/|Chromium\/|Edg\/|OPR\//.test(navigator.userAgent)),pn=.05,Fi=6,zi=12,Wi=.1,mn=.1,Oi=170,Li=64,vn=56;function Ei(e,t,a,n){const i=e<0?1-n:1+n,s=Math.max(.05,a*i),o=Math.exp(-Math.pow(Math.abs(e)/s,t)),r=Math.exp(-Math.pow(1/s,t));return Math.max(0,(o-r)/(1-r))}function Hi(e,t,a,n,i){if(a<=0||t<=0)return 0;const s=t*Math.max(0,Math.min(.98,n));if(e<=s)return 0;const o=Math.min(1,(e-s)/Math.max(1,t-s));return a*Math.pow(o,Math.max(.5,i))}function lr(e,t,a){return Math.max(0,Math.min(e,t/2,a/2))}function Mt(e,t,a,n=0){if(a<=0)return 0;const i=Math.min(e,t-e)-n;if(i>=a)return 0;if(i<=0)return a;const s=a-i;return a-Math.sqrt(Math.max(0,a*a-s*s))}function wn(e,t,a,n){const i=a/2+t.cx*t.w,s=Oi*e.rangeWidth*t.w*t.mw,o=n*.82*Math.min(1,e.scale),r=Math.min(o,(Li*e.rangeHeight*t.h+t.lift)*e.bandPosition),d=n-e.bandOffset,l=Math.min(1,t.corner*4),h=e.bandTail*(1-l*l*(3-2*l)),u=h>.001,b=u?e.bandTailOverflow:0,g=u?-b:i-s,f=u?a+b:i+s,T=[];for(let c=0;c<=vn;c++){const p=g+(f-g)*c/vn,w=Math.max(-1,Math.min(1,(p-i)/Math.max(1,s))),$=(p<i?i:a-i)+b,M=Ei(w,e.bandCurve,e.bandSpread,e.bandSkew)+Hi(Math.abs(p-i),$,h,e.bandTailPosition,e.bandTailCurve),F=t.corner>0?Mt(p,a,lr(e.radius,a,n))*t.corner:0;T.push([p,d-r*M-F])}return T}function Ri(e,t,a,n,i){for(const[s,o]of[["",1],["-z",.5]]){const r=u=>(u*o).toFixed(1)+"px",d=a.map(([u,b])=>`${r(u)} ${r(b)}`),l=`polygon(0 ${r(i)}, ${d.join(", ")}, ${r(n)} ${r(i)})`,h=`polygon(0 0, ${r(n)} 0, ${r(n)} ${r(i)}, ${d.slice().reverse().join(", ")}, 0 ${r(i)})`;e.style.setProperty(`--vb-clip-below${s}-${t}`,l),e.style.setProperty(`--vb-clip-above${s}-${t}`,h)}}function Di(e,t,a){let n=a;for(let r=0;r<t.length;r++)t[r][1]<n&&(n=t[r][1]);const i=Math.max(0,Math.min(.9,Math.floor((n-Fi)/a/pn)*pn));if(i===e.filterTop)return;e.filterTop=i;const s=1+Math.max(Wi,zi/a),o=e.filter;o.setAttribute("x",`${-mn*100}%`),o.setAttribute("width",`${(1+2*mn)*100}%`),o.setAttribute("y",`${(i*100).toFixed(0)}%`),o.setAttribute("height",`${((s-i)*100).toFixed(1)}%`)}function Ni(e,t,a){const{canvas:n,ctx:i,el:s,config:o}=e;if(!n||!i)return;const r=s.clientWidth,d=s.clientHeight;if(!r||!d)return;const l=Math.min(ki,typeof window<"u"&&window.devicePixelRatio||1),h=Math.round(r*l),u=Math.round(d*l);(n.width!==h||n.height!==u)&&(n.width=h,n.height=u),i.setTransform(l,0,0,l,0,0),i.clearRect(0,0,r,d);const b=e.haloCanvas,g=e.haloCtx;b&&g&&((b.width!==h||b.height!==u)&&(b.width=h,b.height=u),g.setTransform(l,0,0,l,0,0),g.clearRect(0,0,r,d));const f=Math.min(1,.6*o.bandStrength*t.strength);if(f<.005||o.bandWidth<=0)return;const T=o.theme==="dark",c=o.bandWidth*(1+.35*t.level),p=o.bandAberration*(.35+.65*t.level),w=(4+12*p)*o.scale,$=4*p*o.scale,M=(z,X)=>{i.beginPath(),i.moveTo(a[0][0]+z,a[0][1]+X);for(let R=1;R<a.length;R++)i.lineTo(a[R][0]+z,a[R][1]+X)},F={r:o.bandColors.above,g:o.bandColors.mid,c:o.bandColors.core,b:o.bandColors.below},D=(T?.42:.4)*f,H=14*c,Y=3.5*o.bandWidth/2,V=Y*l,y=typeof i.filter=="string",m=y?"0px":`${Y.toFixed(2)}px`;e.cssBlur!==m&&(s.style.setProperty(`--vb-band-blur-${o.id}`,m),s.style.setProperty(`--vb-band-halo-blur-${o.id}`,y?"0px":`${(Y*3).toFixed(2)}px`),e.cssBlur=m);const v=[[1,.16],[.72,.2],[.46,.26],[.22,.34]],C=[{rgb:F.r,a:1,ox:$,oy:-w},{rgb:F.g,a:.55,ox:$*.35,oy:-w*.35},{rgb:F.b,a:1,ox:-$,oy:w},{rgb:F.c,a:.9,ox:0,oy:0}];i.lineCap="round",i.lineJoin="round",i.globalCompositeOperation="source-over";const S=a[0][0],P=a[a.length-1][0],ee=(z,X)=>{const R=i.createLinearGradient(S,0,P,0),I=o.bandTail>0?.015:.18;return R.addColorStop(0,`rgba(${z}, 0)`),R.addColorStop(I,`rgba(${z}, ${X.toFixed(3)})`),R.addColorStop(1-I,`rgba(${z}, ${X.toFixed(3)})`),R.addColorStop(1,`rgba(${z}, 0)`),R},N=!y&&g?g:i;y&&(i.filter=`blur(${(V*3).toFixed(1)}px)`),N.lineCap="round",N.lineJoin="round",N.strokeStyle=ee(F.c,D*.3),N.lineWidth=H*2.2,N.beginPath(),N.moveTo(a[0][0],a[0][1]);for(let z=1;z<a.length;z++)N.lineTo(a[z][0],a[z][1]);N.stroke(),y&&(i.filter=`blur(${V.toFixed(1)}px)`);for(const z of C)for(const[X,R]of v)i.strokeStyle=ee(z.rgb,D*z.a*R),i.lineWidth=Math.max(.6,H*X),M(z.ox,z.oy),i.stroke();y&&(i.filter="none"),i.globalCompositeOperation="source-over"}function ji(e){return(1-Math.cos(or*e))/2}function Bi(e,t){const a=e.analyser,n=e.time,i=e.freq;a.getFloatTimeDomainData(n);let s=0;for(let r=0;r<n.length;r++)s+=n[r]*n[r];t.level=Math.sqrt(s/n.length)*$i*e.config.sensitivity,a.getByteFrequencyData(i);const o=a.context.sampleRate/a.fftSize;for(let r=0;r<3;r++){const[d,l]=Si[r],h=Math.max(0,Math.floor(d/o)),u=Math.min(i.length-1,Math.ceil(l/o));let b=0;for(let f=h;f<=u;f++)b+=i[f];const g=u>=h?b/(u-h+1)/255:0;t.bands[r]=g*Mi*e.config.sensitivity}}const Se={level:0,bands:[0,0,0]};function sr(e){Ne=requestAnimationFrame(sr);const t=$t?e-$t:0;if($t=e,Qt){if(gt=!gt,gt)return;e>=hn&&(Qt=!1,Ee=0)}else t>wi?Ee?e-Ee>xi&&(Qt=!0,gt=!1,hn=e+yi):Ee=e:Ee=0;e-ia<vi||(ia=e,Ge.forEach(a=>{var n,i,s;const{el:o,config:r,source:d,s:l}=a,h=r.paused;if(h&&a.paintedConfig===r)return;const u=h?0:l.lastTs?Math.min(.05,(e-l.lastTs)/1e3):1/60;l.lastTs=e,l.t+=u;const b=l.t;if(!h)if(a.analyser)Bi(a,Se);else{const x=d.getLevel?He(d.getLevel()):0;Se.level=x,Se.bands[0]=x,Se.bands[1]=x*(.72+.28*Math.sin(b*9.1)),Se.bands[2]=x*(.6+.4*Math.sin(b*13.7+2))}const g=fn(Se.level,r.threshold);l.level=Ve(l.level,g,u,r.attack,r.release);for(let x=0;x<3;x++){const k=fn(Se.bands[x],r.threshold*.6);l.bands[x]=Ve(l.bands[x],k,u,r.attack,r.release*1.15),a.surface&&(l.fastBands[x]=Ve(l.fastBands[x],k,u,r.attack*.6,gn))}a.surface&&(l.fast=Ve(l.fast,g,u,r.attack*.6,gn));const f=Vr*r.lobeSpacing;if(!h){const x=(n=d.getMotion)==null?void 0:n.call(d);l.motion=x?{gather:He(x.gather),offset:x.offset??0,stretch:He(x.stretch??0),heldLevel:He(x.heldLevel??0),cornerFollow:He(x.cornerFollow??0)}:ir}const T=l.motion,c=T.gather,p=o.clientWidth,w=o.clientHeight,$=r.reducedMotion?0:T.offset*f/2,M=1-c*.6,F=1-c*.45,D=1+c*.3*T.stretch,H=r.reducedMotion?.5:.5+.5*Math.sin(or*b/r.breatheDuration),Y=l.level+(1-l.level)*r.idle*H,V=Math.max(0,Math.min(1,(c-.25)/.75)),y=V*V*(3-2*V),m=Math.max(Y,T.heldLevel*y),v=.15+.85*m,C=.5+r.reach*m,S=(.85+r.spread*m)*D;if(r.flow!==0&&!r.reducedMotion&&(l.phase=((l.phase+r.flow*m*u)%f+f)%f,l.drift+=r.flow*m*u),a.surface){for(let k=0;k<ne.length;k++){const Q=ne[k],U=un(Q.x*r.lobeSpacing+l.phase,f);cn[k]=p/2+($+U*M)*S;const j=r.bands?.6+.7*l.fastBands[Q.band]:1;dn[k]=(j+(1-j)*c)*bn(U,f)}const x=l.fast+(1-l.fast)*r.idle*H;p&&w&&a.surface.look.draw(a.surface.state,r,{cw:p,ch:w,lobeX:cn,lobeL:dn,w:S,lift:Math.max(x,T.heldLevel*y),glow:v,t:b,dt:u,drift:l.drift,gather:c}),o.style.setProperty(`--vb-level-${r.id}`,l.level.toFixed(3)),o.style.setProperty(`--vb-glow-${r.id}`,v.toFixed(3)),(i=a.onLevel)==null||i.call(a,l.level),a.paintedConfig=r;return}o.style.setProperty(`--vb-level-${r.id}`,l.level.toFixed(3)),o.style.setProperty(`--vb-cx-${r.id}`,`${$.toFixed(1)}px`),o.style.setProperty(`--vb-mw-${r.id}`,F.toFixed(3));const P=r.bend*m;o.style.setProperty(`--vb-bh-${r.id}`,`${Math.max(0,P).toFixed(1)}px`);const ee=r.bend>0?Math.min(1,P/r.bend):0;o.style.setProperty(`--vb-bendA-${r.id}`,ee.toFixed(3));const N={cx:$,w:S,h:C,mw:F,lift:P,strength:ee,level:l.level,corner:c},z=p/2+$*S,X=30*r.scale*S,R=lr(r.radius,p,w),I=c*T.cornerFollow;o.style.setProperty(`--vb-cy-${r.id}`,`${(-Mt(z,p,R,X*1.4)*I).toFixed(1)}px`),l.warp=Ve(l.warp,c>.02?0:1,u,Ai,Ci);const O=l.warp,L=a.displace!=null&&O<Ti;if(L!==a.warpOff&&(a.warpOff=L,L?o.setAttribute("data-voice-warp","off"):o.removeAttribute("data-voice-warp")),p&&w&&(a.ctx||a.displace)){const x=wn(r,N,p,w);(a.displace&&!L||r.coreLight>0)&&Ri(o,r.id,x,p,w),a.filter&&!L&&Pi&&Di(a,x,w),a.ctx&&Ni(a,N,x)}if(a.displace&&!L){const x=r.reducedMotion?0:r.distortion*120*r.scale*(.15+.85*m)*O;a.displace.scale.baseVal=x,a.noiseShift&&(a.noiseShift.dx.baseVal=8*r.scale*Math.sin(b*.9),a.noiseShift.dy.baseVal=4*r.scale*Math.sin(b*.6+1.3))}o.style.setProperty(`--vb-glow-${r.id}`,v.toFixed(3)),o.style.setProperty(`--vb-h-${r.id}`,C.toFixed(3)),o.style.setProperty(`--vb-w-${r.id}`,S.toFixed(3));for(let x=0;x<ne.length;x++){const k=ne[x],Q=un(k.x*r.lobeSpacing+l.phase,f),U=(r.bands?.6+.7*l.bands[k.band]:1)*bn(Q,f);o.style.setProperty(`--vb-x${x}-${r.id}`,`${(Q*M).toFixed(1)}px`),o.style.setProperty(`--vb-l${x}-${r.id}`,U.toFixed(3));const j=p/2+($+Q*M)*S,ae=-Mt(j,p,R,X)*I;o.style.setProperty(`--vb-y${x}-${r.id}`,`${ae.toFixed(1)}px`),on[x]=j,ln[x]=ae,sn[x]=U}const te=r.staticColors||r.reducedMotion||r.hueRange===0?0:-r.hueRange+2*r.hueRange*ji(b/r.hueDuration);if(o.style.setProperty(`--vb-hue-${r.id}`,`${te.toFixed(2)}deg`),a.pixel&&p&&w){if(e-a.hueBaseReadAt>500){a.hueBaseReadAt=e;const k=getComputedStyle(o).getPropertyValue("--voice-hue-base").trim(),Q=k?parseFloat(k):NaN;a.hueBaseOverride=Number.isFinite(Q)?Q:null}ci(a.pixel,r,{cw:p,ch:w,lobeX:on,lobeY:ln,lobeL:sn,w:S,h:C,maskWidth:F,lift:P,cy:-Mt(z,p,R,X*1.4)*I,glow:v,beamX:z,hue:(a.hueBaseOverride??r.hueBase)+te,band:r.bandStrength>0?wn(r,N,p,w):null,bandAlpha:ee,bandSplit:(4+12*r.bandAberration*(.35+.65*l.level))*r.scale,level:l.level,dt:u,pointer:a.pointer,gather:c});const x=oa.get(a.el);if(x&&a.pixel.litN>0){oa.delete(a.el);const k=a.el.querySelector(":scope > [data-voice-beam-flyers]");k&&performance.now()-x.at<1500&&pi(a.pixel,k,x.origin,r.reducedMotion,x.at+Xi)}}(s=a.onLevel)==null||s.call(a,l.level),a.paintedConfig=r}))}function qi(){Ne==null&&(ia=0,$t=0,Ee=0,Ne=requestAnimationFrame(sr))}function Ii(){Ge.size===0&&Ne!=null&&(cancelAnimationFrame(Ne),Ne=null)}function Vi(e){const t=ra.get(e);t&&(t.level=0,t.fast=0,t.bands=[0,0,0],t.fastBands=[0,0,0])}const Xi=950,oa=new WeakMap;function Yi(e,t){oa.set(e,{origin:t,at:performance.now()})}function Gi(e,t){for(const a of Ge){if(a.el!==e||!a.pixel)continue;const n=e.querySelector(":scope > [data-voice-beam-flyers]");n&&gi(a.pixel,n,t,a.config.reducedMotion);return}}function Ki(e,t,a,n){var i,s;const o={el:e,config:t,source:a,onLevel:n,analyser:null,releaseAnalyser:null,time:null,freq:null,canvas:null,ctx:null,haloCanvas:null,haloCtx:null,displace:null,noiseShift:null,filter:null,filterTop:-1,s:mi(e),paintedConfig:null,cssBlur:null,warpOff:e.hasAttribute("data-voice-warp"),surface:null,pixel:null,pointer:null,hueBaseOverride:null,hueBaseReadAt:0};if(t.look==="dither"||((i=t.lookPlugin)==null?void 0:i.kind)==="pixel"){const l=e.querySelector(":scope > [data-voice-beam-surface]"),h=e.querySelector(":scope > [data-voice-beam-pixel-glow]");l&&(o.pixel=ei(l,h)),e.style.setProperty(`--vb-pixel-glow-${t.id}`,t.pixelGlow.toFixed(3))}else if(((s=t.lookPlugin)==null?void 0:s.kind)==="surface"){const l=e.querySelector(":scope > [data-voice-beam-surface]"),h=l?t.lookPlugin.create(l):null;h&&(o.surface={look:t.lookPlugin,state:h})}t.distortion>0&&(o.displace=e.querySelector(":scope > svg feDisplacementMap"),o.noiseShift=e.querySelector(":scope > svg feOffset"),o.filter=e.querySelector(":scope > svg filter"));const r=e.querySelector(":scope > [data-voice-beam-band]");if(r){o.canvas=r,o.ctx=r.getContext("2d");const l=e.querySelector(":scope > [data-voice-beam-band-halo]");l&&(o.haloCanvas=l,o.haloCtx=l.getContext("2d"))}if(o.s.lastTs=0,a.stream){const l=Gr(a.stream);l&&(o.analyser=l.analyser,o.releaseAnalyser=l.release,o.time=new Float32Array(l.analyser.fftSize),o.freq=new Uint8Array(l.analyser.frequencyBinCount))}let d=null;if(o.pixel&&t.pixelMagnet>0){const l=u=>{const b=e.getBoundingClientRect();o.pointer={x:u.clientX-b.left,y:u.clientY-b.top}},h=()=>{o.pointer=null};e.addEventListener("pointermove",l,{passive:!0}),e.addEventListener("pointerdown",l,{passive:!0}),e.addEventListener("pointerleave",h,{passive:!0}),e.addEventListener("pointercancel",h,{passive:!0}),d=()=>{e.removeEventListener("pointermove",l),e.removeEventListener("pointerdown",l),e.removeEventListener("pointerleave",h),e.removeEventListener("pointercancel",h)}}return Ge.add(o),qi(),()=>{var l;d?.(),Ge.delete(o),(l=o.releaseAnalyser)==null||l.call(o),Ii()}}const Ui={scale:1,glowSize:1,strokeOpacity:1,innerOpacity:1,bloomOpacity:1,idle:.18,reach:1.2,spread:1.05,flow:48,bend:60,bandStrength:1.55,bandWidth:2.15,bandPosition:.35,bandCurve:1.75,bandSpread:.87,bandSkew:.12,bandOffset:-27,bandTail:.59,bandTailPosition:.67,bandTailCurve:2.4,bandTailOverflow:15,bandAberration:.89,distortion:.62,distortionDetail:2.3,glowWidth:.65,glowHeight:1.25,lobeSpacing:.85,rangeWidth:.75,rangeHeight:1,softness:1.07,coreSize:1,coreLight:0,coreLightWidth:1,coreLightHeight:1,strokeScale:1,innerScale:1,innerHeight:1,bloomScale:1,bloomHeight:1,pixelSize:1},Ji={default:{},pill:{scale:.45,glowSize:.95,strokeOpacity:1.2,innerOpacity:.85,reach:1.35,spread:1.1,flow:0,bend:23,bandStrength:1.55,bandWidth:1.85,bandCurve:1.95,bandSpread:.38,bandOffset:-16,bandTail:0,distortion:.45,distortionDetail:3,glowWidth:.65,glowHeight:.95,lobeSpacing:.45,rangeWidth:.8,rangeHeight:.7,softness:.88,coreSize:.25,strokeScale:1.25,innerScale:.95,bloomScale:1.05,bloomHeight:2.25},mobile:{scale:1.25,spread:.45,reach:3,flow:60,bend:70,bandWidth:2.4,bandCurve:1.55,bandSpread:.9,bandOffset:-50,bandTail:.62,bandTailPosition:.42,bandTailCurve:2.7,bandTailOverflow:22,bandStrength:1.8,distortionDetail:2,glowWidth:1.15,glowHeight:2.1,lobeSpacing:1.35,rangeWidth:1.25,rangeHeight:1.2,softness:1.1}},Qi={default:{brightness:1.15},pill:{brightness:1.35,saturation:1.5},mobile:{strength:1,brightness:1.2,saturation:1.5}},_i={default:{},pill:{},mobile:{strength:1}};function Zi(e="default",t="dark"){return(t==="light"?_i[e]:void 0)??Qi[e]}const eo={default:{bandStrength:1.7},pill:{bandStrength:2},mobile:{bandStrength:1.7}},xn={scale:1.05,spread:.6,bandStrength:3,bandPosition:.44,glowWidth:1.2,rangeHeight:.85,softness:1.09,innerHeight:1.2,bloomHeight:.35},to={bend:68,bandStrength:1.3,bandWidth:2.45,bandSkew:0},ao={default:{pixelSize:.85},mobile:{scale:1,spread:.9,flow:56,bend:19,bandStrength:1.05,bandWidth:3,bandPosition:.5,bandTailPosition:.21,glowWidth:1.6,glowHeight:3,lobeSpacing:1.2,softness:.84,coreSize:.85,innerHeight:1.6,bloomHeight:.3}},no={default:.38};function ro(e,t){return(t==="dither"?no[e]:void 0)??.6}const io={mobile:1.5};function oo(e){return io[e]??1.1}const lo={mobile:.6};function so(e){return lo[e]??0}function yn(e,t,a,n){var i;const s=n==="dither",o=s?{...xn,...to}:xn,r=s?ao[t]:n.kind==="pixel"?(i=n.types)==null?void 0:i[t]:void 0;if(t==="mobile"&&a==="dark")return{...e,...o,...r};const d=cr("mobile","dark"),l={...e};for(const h of Object.keys(o)){const u=o[h];l[h]=d[h]?Math.round(e[h]*(u/d[h])*1e3)/1e3:u}return{...l,...r}}function cr(e="default",t="dark",a="glow"){const n=co(e,t);return a==="dither"?yn(n,e,t,"dither"):typeof a=="object"&&a.kind==="pixel"?yn(n,e,t,a):n}function co(e,t){const a=Ji[e],n={};return t==="light"&&(a.reach===void 0&&(n.reach=1.8),a.spread===void 0&&(n.spread=.8),a.coreLight===void 0&&(n.coreLight=1.8)),{...Ui,...n,...a,...t==="light"?eo[e]:void 0}}const pt={dark:{core:"255, 255, 255",above:"255, 70, 80",mid:"90, 255, 150",below:"80, 140, 255"},light:{core:"197, 139, 255",above:"255, 122, 182",mid:"126, 196, 255",below:"45, 255, 171"}},ho=1,uo=16,bo=6e4,$n=typeof navigator<"u"&&/AppleWebKit/.test(navigator.userAgent)&&!/Chrome\/|Chromium\/|Edg\/|OPR\//.test(navigator.userAgent),fo=(()=>{if(typeof document>"u")return!0;const e=document.createElement("canvas").getContext("2d");return!!e&&typeof e.filter=="string"})(),Mn=new Set;function go(e){Mn.has(e)||typeof console>"u"||(Mn.add(e),console.warn(`voice-glow: look="${e}" is not built in; drawing the glow. Built in: "glow", "dither". `+(e==="mosaic"||e==="dots"||e==="lines"?"Mosaic, dots and lines are Libraries Pro looks since 0.5.0: pass the look object (look={mosaic}).":"Other looks plug in as objects (VoiceLook).")))}function po(){const[e,t]=W.useState(()=>typeof window>"u"||window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");return W.useEffect(()=>{if(typeof window>"u")return;const a=window.matchMedia("(prefers-color-scheme: dark)"),n=i=>t(i.matches?"dark":"light");return a.addEventListener("change",n),()=>a.removeEventListener("change",n)},[]),e}function mo(){const[e,t]=W.useState(()=>typeof window>"u"||!window.matchMedia?!1:window.matchMedia("(prefers-reduced-motion: reduce)").matches);return W.useEffect(()=>{if(typeof window>"u"||!window.matchMedia)return;const a=window.matchMedia("(prefers-reduced-motion: reduce)"),n=i=>t(i.matches);return a.addEventListener("change",n),()=>a.removeEventListener("change",n)},[]),e}function vo(e,t){return e==="auto"?t:e}const Mo=W.forwardRef(function({children:e,type:t="default",look:a="glow",pixelSize:n,pixelGlow:i,pixelDust:s,pixelDome:o,pixelMagnet:r,pixelExitTarget:d,dotSize:l=1,dotGap:h=1,dotShape:u="round",lineWidth:b=1,lineGap:g=1,linePattern:f="rows",seeThrough:T=!1,texture:c=.6,gravity:p=1,surfaceHeight:w=1,surfaceCurve:$=1,surfaceTail:M=0,surfaceTailPosition:F=.6,surfaceTailCurve:D=2.4,surfaceFade:H=.2,scale:Y,stream:V=null,level:y=0,sensitivity:m=3.1,threshold:v=.015,attack:C=.325,release:S=.86,idle:P,breatheDuration:ee=5.2,reach:N,spread:z,bands:X=!0,flow:R,motion:I=null,colorVariant:O="colorful",colors:L,tint:te,tintAmount:x=1,bandColors:k,theme:Q="dark",staticColors:U=!1,hueRange:j,hueDuration:ae,active:J=!0,paused:de=!1,borderRadius:Ae,brightness:Ke,saturation:Tt,glowSize:Pt,strokeOpacity:Ft,innerOpacity:Te,bloomOpacity:Ue,bend:zt,bandStrength:Wt,bandWidth:Ot,bandPosition:Lt,bandCurve:ge,bandSpread:Pe,bandSkew:Je,bandOffset:E,bandTail:_,bandTailPosition:re,bandTailCurve:fe,bandTailOverflow:Et,bandAberration:Ht,distortion:Rt,distortionDetail:Dt,glowWidth:dr,glowHeight:hr,lobeSpacing:ur,rangeWidth:br,rangeHeight:fr,softness:gr,coreSize:pr,coreLight:mr,coreLightWidth:vr,coreLightHeight:wr,strokeScale:xr,innerScale:yr,innerHeight:$r,bloomScale:Mr,bloomHeight:Sr,strength:kr,className:Cr,style:Ar,css:ha,onLevel:ua,onActivate:Nt,onDeactivate:jt,onAnimationEnd:Bt,...Tr},je){const xe=W.useId().replace(/:/g,"-"),Pr=po(),se=vo(Q,Pr),ba=L?L.join("|"):"",Fr=k?[k.core,k.above,k.mid,k.below].join("|"):"",ie=typeof a=="object"&&a!==null?a:null,ye=ie?ie.name:a==="dither"?"dither":"glow";!ie&&a!==ye&&go(String(a));const A=cr(t,se,ie??ye),Z=Math.max(.05,Y??A.scale),fa=Pt??A.glowSize,ga=n??A.pixelSize,pa=r??(ie?.kind==="pixel"?ie.magnet??.7:.7),ma=i??ro(t,ye),va=s??oo(t),wa=o??so(t),Qe=Ft??A.strokeOpacity,_e=Te??A.innerOpacity,Ze=Ue??A.bloomOpacity,xa=P??A.idle,ya=N??A.reach,$a=z??A.spread,Ma=(R??A.flow)*Z,Sa=(zt??A.bend)*Z,ka=Wt??A.bandStrength,Ca=(Ot??A.bandWidth)*Z,Aa=Lt??A.bandPosition,Ta=ge??A.bandCurve,Pa=Pe??A.bandSpread,Fa=Je??A.bandSkew,za=(E??A.bandOffset)*Z,Wa=_??A.bandTail,Oa=re??A.bandTailPosition,La=fe??A.bandTailCurve,Ea=(Et??A.bandTailOverflow)*Z,Ha=Ht??A.bandAberration,zr=Rt??A.distortion,Ra=(Dt??A.distortionDetail)/Z,et=(dr??A.glowWidth)*Z,tt=(hr??A.glowHeight)*Z,Da=(ur??A.lobeSpacing)*Z,at=(br??A.rangeWidth)*Z,nt=(fr??A.rangeHeight)*Z,rt=gr??A.softness,it=(pr??A.coreSize)*Z,Be=Math.max(0,Math.min(3,mr??A.coreLight)),Na=vr??A.coreLightWidth,ja=wr??A.coreLightHeight,ot=xr??A.strokeScale,lt=yr??A.innerScale,st=$r??A.innerHeight,ct=Mr??A.bloomScale,dt=Sr??A.bloomHeight,qt=mo(),Fe=W.useRef(null),[$e,Ba]=W.useState(J),[pe,qa]=W.useState(!1),[It,Wr]=W.useState(!0),[Or,Lr]=W.useState(null),[Er,Hr]=W.useState(0);W.useEffect(()=>{if(!$n)return;const B=Fe.current;if(!B)return;const q=()=>Hr(B.clientWidth*B.clientHeight);if(q(),typeof ResizeObserver>"u")return;const G=new ResizeObserver(q);return G.observe(B),()=>G.disconnect()},[]);const Ia=ie?.kind==="surface",qe=ye==="dither"||ie?.kind==="pixel",me=Ia||qe,Va=qe?"pixel":Ia?"surface":"glow",ze=me||$n&&Er>bo?0:zr;W.useEffect(()=>{if(Ae!=null)return;const B=Fe.current;if(!B)return;const q=()=>{const Me=B.firstElementChild;if(!Me)return;const ve=getComputedStyle(Me),We=parseFloat(ve.borderTopLeftRadius);!isNaN(We)&&We>0&&Lr(We)};q();const G=new MutationObserver(q);return G.observe(B,{childList:!0,subtree:!1}),()=>G.disconnect()},[Ae,e]),W.useEffect(()=>{J&&!$e&&!pe?Ba(!0):!J&&$e&&!pe&&qa(!0)},[J,$e,pe]);const Vt=W.useRef(J);W.useLayoutEffect(()=>{const B=Vt.current&&!J,q=!Vt.current&&J;Vt.current=J;const G=Fe.current;if(q&&G&&Vi(G),!(B||q)||!qe||!G||!d)return;const Me=G.getBoundingClientRect(),ve=d.getBoundingClientRect(),We={x:ve.left+ve.width/2-Me.left,y:ve.top+ve.height/2-Me.top,w:ve.width,h:ve.height};B?Gi(G,We):qt||(Yi(G,We),G.setAttribute("data-arriving",""),window.setTimeout(()=>G.removeAttribute("data-arriving"),1200))},[J]),W.useEffect(()=>{const B=Fe.current;if(!B||typeof IntersectionObserver>"u")return;const q=new IntersectionObserver(G=>{for(const Me of G)Wr(Me.isIntersecting)},{rootMargin:"256px"});return q.observe(B),()=>q.disconnect()},[]);const Rr=W.useCallback(B=>{const q=B.animationName;q.includes("fade-out")?(Ba(!1),qa(!1),jt?.()):q.includes("fade-in")&&Nt?.(),Bt?.(B)},[Nt,jt,Bt]),oe=qr[se],ht=Ae??Or??uo,Xt=Zi(t,se),Dr=kr??Xt.strength??oe.strength??1,Xa=j??oe.hueRange??24,Ya=ae??oe.hueDuration??12,ut=Ke??Xt.brightness??oe.brightness,bt=Tt??Xt.saturation??oe.saturation,Ga=W.useMemo(()=>kn({id:xe,borderRadius:ht,borderWidth:ho,strokeOpacity:oe.strokeOpacity*Qe,innerOpacity:oe.innerOpacity*_e,bloomOpacity:oe.bloomOpacity*Ze,innerShadow:oe.innerShadow,colorVariant:O,colors:L,brightness:ut,saturation:bt,theme:se,hueBase:oe.hueBase??0,glowSize:fa*Z,glowWidth:et,glowHeight:tt,strokeScale:ot,innerScale:lt,innerHeight:st,bloomScale:ct,bloomHeight:dt,coreSize:it,coreLight:Be,coreLightWidth:Na,coreLightHeight:ja,rangeWidth:at,rangeHeight:nt,softness:rt,distortion:ze>0,scale:Z,look:Va}),[xe,ht,oe,O,ba,ut,bt,se,A,fa,Qe,_e,Ze,Z,et,tt,ot,lt,st,ct,dt,it,Be,Na,ja,at,nt,rt,ze>0,Va]),Ka=W.useMemo(()=>({id:xe,sensitivity:Math.max(0,m),threshold:Math.max(0,Math.min(.95,v)),attack:Math.max(0,C),release:Math.max(0,S),idle:Math.max(0,Math.min(1,xa)),breatheDuration:Math.max(.2,ee),reach:Math.max(0,ya),spread:Math.max(0,$a),bands:X,flow:Ma,lobeSpacing:Math.max(.1,Da),bend:Math.max(0,Sa),bandStrength:Math.max(0,ka),bandWidth:Math.max(0,Ca),bandPosition:Math.max(0,Aa),bandCurve:Math.max(.3,Ta),bandSpread:Math.max(.05,Pa),bandSkew:Math.max(-.9,Math.min(.9,Fa)),bandOffset:za,bandTail:Math.max(0,Math.min(1.5,Wa)),bandTailPosition:Math.max(0,Math.min(.98,Oa)),bandTailCurve:Math.max(.5,La),bandTailOverflow:Math.max(0,Ea),bandAberration:Math.max(0,Math.min(1,Ha)),rangeWidth:at,rangeHeight:nt,theme:se,tint:te&&Xe(te)||null,tintAmount:Math.max(0,Math.min(1,x)),bandColors:{core:k?.core&&ft(k.core)||pt[se].core,above:k?.above&&ft(k.above)||pt[se].above,mid:k?.mid&&ft(k.mid)||pt[se].mid,below:k?.below&&ft(k.below)||pt[se].below},distortion:Math.max(0,Math.min(1,ze)),coreLight:Be,scale:Z,radius:ht,hueRange:Math.max(0,Xa),hueDuration:Math.max(.5,Ya),staticColors:O==="mono"?!0:U,reducedMotion:qt,paused:de,look:ye,lookPlugin:ie,palette:Sn[O][se].map((B,q)=>{const G=L?.[q];return G&&Xe(G)||Xe(B)||[255,255,255]}),saturation:bt,hueBase:oe.hueBase??0,pixelSize:Math.max(.3,ga),pixelGlow:Math.max(0,Math.min(1,ma)),pixelDust:Math.max(0,va),pixelDome:Math.max(0,wa),pixelMagnet:Math.max(0,Math.min(1,pa)),dotSize:Math.max(.1,l),dotGap:Math.max(.3,h),dotShape:u==="square"?"square":"round",lineWidth:Math.max(.05,b),lineGap:Math.max(.3,g),linePattern:f==="columns"||f==="grid"?f:"rows",seeThrough:T,texture:Math.max(0,Math.min(1,c)),gravity:Math.max(.05,p),surfaceHeight:Math.max(.1,w),surfaceCurve:Math.max(-3,Math.min(5,$)),surfaceTail:Math.max(-2,Math.min(3,M)),surfaceTailPosition:Math.max(0,Math.min(.98,F)),surfaceTailCurve:Math.max(.5,D),surfaceFade:Math.max(0,Math.min(1,H)),layers:{glowWidth:et,glowHeight:tt,innerScale:lt,innerHeight:st,bloomScale:ct,bloomHeight:dt,strokeScale:ot,softness:rt,coreSize:it,innerOpacity:_e,bloomOpacity:Ze,strokeOpacity:Qe,brightness:ut}}),[xe,m,v,C,S,xa,ee,ya,$a,X,Ma,Da,Sa,ka,Ca,Aa,Ta,Pa,Fa,za,Wa,Oa,La,Ea,Ha,at,nt,se,te,x,Fr,ze,Be,Z,ht,Xa,Ya,U,O,qt,de,ye,ie,ga,ma,va,wa,pa,ba,bt,oe,l,h,u,b,g,f,T,c,p,w,$,M,F,D,H,et,tt,lt,st,ct,dt,ot,rt,it,_e,Ze,Qe,ut]),Ua=W.useRef(y);Ua.current=y;const Yt=W.useRef(ua);Yt.current=ua;const Ja=W.useRef(I);Ja.current=I,W.useEffect(()=>{if(!($e||pe)||!It)return;const B=Fe.current;return B?Ki(B,Ka,{stream:V,getLevel:()=>{const q=Ua.current;return typeof q=="function"?q():q},getMotion:()=>{const q=Ja.current;return typeof q=="function"?q():q}},q=>{var G;return(G=Yt.current)==null?void 0:G.call(Yt,q)}):void 0},[Ka,V,$e,pe,It]);const Nr=W.useCallback(B=>{Fe.current=B,typeof je=="function"?je(B):je&&(je.current=B)},[je]),jr={...Ar??{},"--voice-strength":Math.max(0,Math.min(1,Dr))};return K.jsxs(K.Fragment,{children:[K.jsx("style",{children:ha?`${Ga}
${ha.split("{id}").join(xe)}`:Ga}),K.jsxs("div",{...Tr,ref:Nr,"data-voice-beam":xe,"data-voice-type":t,"data-voice-look":ye,"data-voice-halfres":"","data-active":$e&&!pe?"":void 0,"data-fading":pe?"":void 0,"data-paused":$e&&!pe&&(!It||de)?"":void 0,"data-listening":V?"":void 0,className:Cr,style:jr,onAnimationEnd:Rr,children:[e,qe&&K.jsx("canvas",{"data-voice-beam-pixel-glow":!0,"aria-hidden":"true"}),me&&K.jsx("canvas",{"data-voice-beam-surface":!0,"aria-hidden":"true"}),qe&&K.jsx("canvas",{"data-voice-beam-flyers":!0,"aria-hidden":"true"}),!me&&K.jsx("div",{"data-voice-beam-bloom":!0}),!me&&ze>0&&K.jsxs(K.Fragment,{children:[K.jsx("div",{"data-voice-beam-warp":"inner"}),K.jsx("div",{"data-voice-beam-warp":"bloom"})]}),!me&&!fo&&K.jsx("canvas",{"data-voice-beam-band-halo":!0,"aria-hidden":"true"}),!me&&K.jsx("canvas",{"data-voice-beam-band":!0,"aria-hidden":"true"}),!me&&Be>0&&K.jsx("div",{"data-voice-beam-core":!0,children:K.jsx("div",{})}),!me&&ze>0&&K.jsx("svg",{"aria-hidden":"true",width:"0",height:"0",style:{position:"absolute",pointerEvents:"none"},children:K.jsxs("filter",{id:`vb-distort-${xe}`,x:"-20%",y:"-20%",width:"140%",height:"140%",colorInterpolationFilters:"sRGB",children:[K.jsx("feTurbulence",{type:"fractalNoise",baseFrequency:`${(.012*Ra).toFixed(4)} ${(.05*Ra).toFixed(4)}`,numOctaves:2,seed:7,result:"noise"}),K.jsx("feOffset",{in:"noise",dx:"0",dy:"0",result:"moved"}),K.jsx("feColorMatrix",{in:"moved",type:"matrix",values:"1 0 0 0 0  0 0 0 0 0.5  0 0 0 0 0  0 0 0 0 1",result:"map"}),K.jsx("feDisplacementMap",{in:"SourceGraphic",in2:"map",scale:0,xChannelSelector:"R",yChannelSelector:"G"})]})})]})]})}),wo={echoCancellation:!1,noiseSuppression:!1,autoGainControl:!1};function mt(){return typeof navigator<"u"&&typeof navigator.mediaDevices<"u"&&typeof navigator.mediaDevices.getUserMedia=="function"}function So(e={}){const{constraints:t,autoStart:a=!1}=e,[n,i]=W.useState(null),[s,o]=W.useState(()=>mt()?"idle":"unsupported"),[r,d]=W.useState(null),l=W.useRef(null),h=W.useRef(t);h.current=t;const u=W.useCallback(()=>{const g=l.current;l.current=null,g&&g.getTracks().forEach(f=>f.stop()),i(null),o(mt()?"idle":"unsupported")},[]),b=W.useCallback(async()=>{if(!mt())return o("unsupported"),null;if(l.current)return l.current;An(),o("requesting"),d(null);try{const g=await navigator.mediaDevices.getUserMedia({audio:{...wo,...h.current??{}}});l.current=g,i(g),o("live");const f=()=>{l.current===g&&(l.current=null,i(null),o("idle"))};return g.getAudioTracks().forEach(T=>T.addEventListener("ended",f)),g}catch(g){const f=g instanceof Error?g:new Error(String(g));return d(f),o(f.name==="NotAllowedError"||f.name==="SecurityError"?"denied":"error"),null}},[]);return W.useEffect(()=>{a&&b()},[a]),W.useEffect(()=>()=>{const g=l.current;l.current=null,g&&g.getTracks().forEach(f=>f.stop())},[]),{stream:n,state:s,error:r,supported:mt(),start:b,stop:u}}export{Ir as LOBE_SPACING,Vr as LOBE_SPAN,Mo as VoiceBeam,Mo as default,An as getAudioContext,$o as isAudioSupported,Xe as parseRgb,so as pixelDomeDefault,oo as pixelDustDefault,ro as pixelGlowDefault,cr as resolveVoiceDefaults,Zi as resolveVoiceStyle,qr as themePresets,So as useMicrophone,Ui as voiceDefaults,ne as voiceLobes,Sn as voicePalettes,Ji as voiceTypePresets,Qi as voiceTypeStyle};
