import { WATER_CONSTANTS } from './wave.ts';

const waterline = `
uniform float T, lv, am;
float line(float x) {
  return lv + am * (${WATER_CONSTANTS.map(({frequency, speed, height}) =>
    `sin(x * ${frequency} + T * (${speed})) * ${height.toFixed(1)}`
  ).join(' + ')});
}
`;

export const waterShader = `${waterline}
half4 main(float2 p) {
  float y = p.y - line(p.x);
  if (y < -.6) return half4(0);
  float d = clamp(y / 420., 0., 1.);
  float3 c = mix(float3(.05,.49,.63), float3(.02,.20,.31), pow(d,.6));
  float ray = sin((p.x+y*.35)*.022+T*.25)*sin((p.x+y*.2)*.041-T*.18);
  c += max(ray,0.)*.07*(1.-d);
  c += float3(.55,.75,.75)*exp(-abs(y-1.5)*.9)*.55;
  float o = smoothstep(-.6,.6,y)*mix(.86,.985,smoothstep(0.,70.,y));
  return half4(c*o,o);
}`;

export const dropShader = `${waterline}
uniform float3 sourceInk, targetInk;
uniform shader A;
uniform shader B;
uniform float2 a0, b0, sa, sb;
uniform float t, seed, still, multiline;

float ease(float x) { return smoothstep(0.,1.,x); }
float2 path(float e) {
  float2 m = mix(a0,b0,.45) + float2((seed-.5)*110.,-20.);
  return mix(mix(a0,m,e),mix(m,b0,e),e);
}
float ball(float2 q,float r) {
  return r < .5 ? 0. : exp2(-dot(q,q)/(r*r));
}
float field(float2 p) {
  float melt = ease(t/.30), land = ease((t-.62)/.30);
  float2 c = path(ease((t-.14)/.60));
  float wob = sin(T*17.+seed*9.)*.12*melt*(1.-land);
  float r = clamp(sqrt(sa.x)*1.05,9.,17.)*ease((t-.08)/.2)*(1.-ease((t-.66)/.2));
  float f = ball((p-c)/float2(1.+wob,1.-wob),r);
  for (int i=1; i<4; i++) {
    float k = float(i);
    float g = ease((t-.14-k*.045)/.60);
    f += ball(p-path(g)-float2(sin(T*7.+k*2.+seed*6.)*3.,0),r*(.62-k*.13));
  }
  if (t < .36) {
    float2 q = (p-c)/mix(float2(1),float2(.22,.55),melt);
    float3 s = A.eval(q+sa*.5).rgb;
    f += mix(mix(s.r,s.g*1.25,ease(t/.12)),s.b*1.7,ease((t-.06)/.2))*(1.-ease((t-.2)/.16));
  }
  if (t > .60 && multiline < .5) {
    float2 q = (p-mix(c,b0,land))/mix(float2(.25,.6),float2(1),land);
    float3 d = B.eval(q+sb*.5).rgb;
    f += mix(d.b*1.7,mix(d.g*1.25,d.r,ease((t-.90)/.10)),ease((t-.74)/.2))*ease((t-.60)/.16);
  }
  return f;
}
half4 main(float2 p) {
  float under = smoothstep(-8.,8.,p.y-line(p.x));
  float3 ink = mix(mix(sourceInk,targetInk,ease(t)),float3(1),under);
  if (still > .5) {
    float alpha = mix(A.eval(p-a0+sa*.5).r,B.eval(p-b0+sb*.5).r,ease(t));
    return half4(ink*alpha,alpha);
  }
  float fade = 0.;
  if (multiline > .5 && t > .7) fade = B.eval(p-b0+sb*.5).r*ease((t-.7)/.3);
  float f = field(p);
  if (f < .05) return half4(ink*fade,fade);
  float liquid = ease((t-.06)/.14)*(1.-ease((t-.80)/.17));
  float w = mix(.5,.09,liquid);
  float cov = smoothstep(.5-w,.5+w,f);
  float depth = clamp((f-.5)*2.,0.,1.);
  float spec = 0.;
  if (liquid > 0. && depth < .55) {
    float2 e = float2(1.2,0);
    float2 n = float2(field(p+e.xy)-field(p-e.xy),field(p+e.yx)-field(p-e.yx));
    n = n/(length(n)+.02)*(1.-depth);
    spec = smoothstep(.45,.85,dot(n,float2(-.6,-.8)));
  }
  float3 body = mix(float3(.04,.49,.64),float3(.62,.90,.92),under);
  float3 liq = body+pow(1.-depth,2.)*.16+spec*.55;
  return half4(mix(ink,liq,liquid)*cov+ink*fade*(1.-cov),cov+fade*(1.-cov));
}`;
