/** Sunlit atmospheric limb. The projection uses the local horizon angle so
 * every layer stays aligned when the camera dives toward the hardware. */
export const stratosphere = /* glsl */ `
float starHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float starField(vec2 uv) {
  vec2 cell = floor(uv), pixel = fract(uv) - .5;
  float seed = starHash(cell);
  pixel += .55 * (vec2(starHash(cell+7.), starHash(cell-2.))-.5);
  float size = max(.022, .53 * fwidth(uv.x));
  float strength = exp(-dot(pixel,pixel)/(size*size));
  return smoothstep(.944,1.,seed) * strength * min(1.,.037/size);
}
vec3 stratosphere(vec3 light, vec3 ray, float altitude, float mu) {
  float angle = mu + sqrt(max(0.,1.-pow(6371.0/(6371.0+altitude),2.)));
  // A compressed blue hour, with separate scattering widths for the cool
  // upper atmosphere and warm aerosols at the apparent edge of the Earth.
  float upper = max(angle,0.);
  float lower = max(-angle,0.);
  float mist = exp(-lower * 29. - upper*14.);
  float band = exp(-abs(angle-.002)*110.);
  float sunX = dot(ray, vec3(.977,0.,-.213));
  float solar = exp(-abs(sunX)*6.);
  float polar = smoothstep(.0,.4,upper);
  vec3 ocean = vec3(.18,.39,.64);
  vec3 surface = light * ocean * (.68 + 1.15*solar);
  vec3 deep = vec3(.00074,.0024,.011);
  vec3 sky = deep + vec3(.002,.027,.16)*exp(-upper*7.);
  sky += light * vec3(.055,.095,.19)*exp(-upper*10.);
  vec2 skyUv = ray.xy/(.85+abs(ray.z));
  float stars = starField(skyUv*94.) + .42*starField(skyUv*184.+.78);
  sky += vec3(.8,.88,1.) * stars * polar * .65;
  vec3 graded = mix(surface, sky, smoothstep(-.024,.006,angle));
  graded += vec3(.017,.142,.47)*mist;
  graded += vec3(.114,.298,.54)*band;
  graded += vec3(1.,.44,.15) * solar * (band*.98 + .13*mist);
  float distanceToSun = length(vec2(sunX,angle-.003));
  graded += vec3(1.,.54,.25) * (1.6*exp(-26.*distanceToSun) + 3.*exp(-122.*distanceToSun));
  return graded;
}
`;
