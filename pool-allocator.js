import {POOL} from './pool.js';
export const CAPACITY=POOL.length;
export function slotKey(i){return 's'+String(i).padStart(3,'0')}
export function slotIndex(s){return typeof s==='string'&&/^s\d{3}$/.test(s)&&Number(s.slice(1))<CAPACITY?Number(s.slice(1)):-1}
export function availableSlot(occupied){for(let i=0;i<CAPACITY;i++){const k=slotKey(i);if(!occupied?.[k])return k}return null}
// Each round permutes the seven equal-sized number ranges. This preserves
// row/field intersections, distribution by columns, and ascending columns.
function permutation(seed){let h=2166136261;for(let i=0;i<seed.length;i++){h^=seed.charCodeAt(i);h=Math.imul(h,16777619)}const p=[1,2,3,4,5,6,7];for(let i=p.length-1;i>0;i--){h=(h+0x6D2B79F5)|0;let t=Math.imul(h^(h>>>15),1|h);t^=t+Math.imul(t^(t>>>7),61|t);let j=((t^(t>>>14))>>>0)%(i+1);[p[i],p[j]]=[p[j],p[i]]}return [0,...p,8]}
export function ticketFor(slot,seed){const i=slotIndex(slot);if(i<0)return null;const p=permutation(seed);return POOL[i].map(f=>f.map(r=>{let out=Array(9).fill(0);r.forEach((v,c)=>{if(v)out[p[c]]=v+10*(p[c]-c)});return out}))}
