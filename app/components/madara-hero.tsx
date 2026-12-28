"use client";

import styles from "./madara-hero.module.css";

export default function MadaraHero() {
  return (
    <div className={styles.wrap} aria-hidden="true">
      <div className={styles.aura} />
      <svg className={styles.art} viewBox="0 0 420 500" role="presentation">
        <defs>
          <linearGradient id="armor" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#8f1428"/><stop offset=".48" stopColor="#4a0b19"/><stop offset="1" stopColor="#16070c"/></linearGradient>
          <linearGradient id="skin" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f1c8b4"/><stop offset="1" stopColor="#9b625e"/></linearGradient>
          <linearGradient id="hair" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#343b43"/><stop offset=".45" stopColor="#090d12"/><stop offset="1" stopColor="#020405"/></linearGradient>
          <radialGradient id="greenGlow"><stop stopColor="#72ffad" stopOpacity=".9"/><stop offset=".45" stopColor="#13e86c" stopOpacity=".32"/><stop offset="1" stopColor="#00a94c" stopOpacity="0"/></radialGradient>
          <filter id="glow"><feGaussianBlur stdDeviation="7"/></filter>
        </defs>
        <ellipse cx="225" cy="290" rx="178" ry="190" fill="url(#greenGlow)" opacity=".8"/>
        <g fill="none" stroke="#38ff8b" strokeWidth="4" opacity=".8" filter="url(#glow)">
          <path d="M48 362 Q-3 285 69 210 Q10 145 95 90 Q67 30 166 48 Q228 -6 290 58 Q388 28 371 143 Q442 200 372 270 Q421 350 341 402"/>
          <path d="M60 390 Q15 330 79 286 M348 74 Q402 125 365 184 M91 104 Q38 83 52 42"/>
        </g>
        <g fill="none" stroke="#31f884" strokeWidth="2.5" opacity=".75">
          <path d="M50 353 Q14 309 63 250 Q29 200 72 163 M362 111 Q405 166 365 219 Q411 269 367 316 M112 57 Q165 15 202 47"/>
          <path d="M74 414 Q118 375 105 337 M326 431 Q300 390 343 361"/>
        </g>
        <path d="M72 500 Q70 421 116 376 L170 343 L270 344 L334 389 Q372 431 379 500Z" fill="#080c0e" stroke="#286b43" strokeWidth="2"/>
        <path d="M105 500 L125 393 L175 355 L240 371 L294 354 L342 401 L363 500Z" fill="url(#armor)" stroke="#9e273a" strokeWidth="3"/>
        <path d="M116 398 L166 361 L197 397 L180 500 L93 500Z" fill="#5b0d1d" stroke="#b12a40" strokeWidth="3"/>
        <path d="M236 383 L286 360 L335 405 L374 500 L275 500Z" fill="#350b16" stroke="#8c1d31" strokeWidth="3"/>
        <path d="M147 366 L187 343 L227 355 L263 343 L300 371 L278 411 L165 414Z" fill="#10151a" stroke="#313b3d" strokeWidth="2"/>
        <path d="M179 335 Q168 297 171 249 L274 242 Q286 294 265 348 L222 375Z" fill="url(#skin)" stroke="#593c3b" strokeWidth="2"/>
        <path d="M169 257 Q143 214 160 147 Q171 67 238 56 Q315 51 324 143 Q334 216 284 268 Q263 296 221 292 Q184 287 169 257Z" fill="url(#skin)" stroke="#2b2225" strokeWidth="3"/>
        <path d="M157 197 Q111 170 93 111 Q48 102 32 49 Q87 64 113 20 Q142 48 157 12 Q185 45 196 0 Q217 36 238 8 Q258 48 289 21 Q296 65 347 55 Q333 102 365 124 Q330 150 318 194 L293 139 L274 93 L247 151 L227 88 L204 161 L183 101Z" fill="url(#hair)" stroke="#1b2926" strokeWidth="3"/>
        <path d="M163 155 Q177 123 206 133 L220 161 L197 153 L179 166Z M240 158 Q265 126 295 143 L306 166 L280 155 L254 168Z" fill="#090d12"/>
        <path d="M178 187 Q199 174 217 185 M241 185 Q263 171 285 184" fill="none" stroke="#362225" strokeWidth="7" strokeLinecap="round"/>
        <path d="M179 195 Q198 188 214 196 M246 195 Q264 187 282 195" fill="none" stroke="#f3e5dc" strokeWidth="3"/>
        <ellipse cx="199" cy="196" rx="8" ry="5" fill="#e21b36"/><ellipse cx="264" cy="195" rx="8" ry="5" fill="#e21b36"/>
        <circle cx="199" cy="196" r="3" fill="#090607"/><circle cx="264" cy="195" r="3" fill="#090607"/>
        <path d="M231 192 L223 229 L236 234 M207 258 Q233 267 255 253" fill="none" stroke="#704547" strokeWidth="3" strokeLinecap="round"/>
        <path d="M171 216 Q183 227 197 221 M275 217 Q289 225 299 213" fill="none" stroke="#a76b68" strokeWidth="2"/>
        <path d="M152 275 L171 302 L205 321 L224 308 L247 325 L278 301 L294 273 L286 344 L238 378 L184 354Z" fill="#0b1014" stroke="#283c36" strokeWidth="2"/>
        <path d="M84 408 L137 377 L183 408 L169 456 L101 468Z" fill="url(#armor)" stroke="#b22b42" strokeWidth="4"/>
        <path d="M274 405 L318 377 L363 421 L385 480 L302 465Z" fill="url(#armor)" stroke="#a52339" strokeWidth="4"/>
        <path d="M95 425 L142 399 L161 415 L132 448Z M299 415 L324 398 L354 432 L327 446Z" fill="#a9253b" opacity=".8"/>
        <g fill="#4dff99"><circle cx="72" cy="215" r="3"/><circle cx="348" cy="250" r="3"/><circle cx="113" cy="82" r="2"/><circle cx="325" cy="93" r="2"/><circle cx="62" cy="385" r="2.5"/></g>
        <g fill="#32f582" opacity=".8"><path d="M48 280 l5 -14 5 14 -5 8Z"/><path d="M367 340 l4 -12 4 12 -4 7Z"/><path d="M108 143 l3 -10 4 10 -4 5Z"/></g>
      </svg>
      <span className={styles.label}>UCHIHA // SHINOBI</span>
    </div>
  );
}
