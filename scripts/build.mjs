import { bundle } from './bundle.mjs';
const result = await bundle();
console.log('Built dist/yejian.html and desktop resources', result);
