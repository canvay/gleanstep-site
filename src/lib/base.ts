/** base 感知路径前缀:本地为 "/",GitHub Pages 为 "/gleanstep-site/"(保证以 / 结尾) */
export const BASE = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : import.meta.env.BASE_URL + '/';
