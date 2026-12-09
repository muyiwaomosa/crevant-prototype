process.argv[2] = '../prototype/PostAnatomy.dc.html';
const A = require('./check.cjs'); const v = new A.Component({}).renderVals();
delete require.cache[require.resolve('./check.cjs')]; process.argv[2] = '../prototype/Post.dc.html';
const P = require('./check.cjs'); let e = [];
v.cols.forEach(c => e = e.concat(P.check(new P.Component({ post: c.post }).renderVals(), c.label)));
v.previews.forEach(p => e = e.concat(P.check(new P.Component({ post: p, variant: 'preview' }).renderVals(), 'prev')));
console.log(e.length ? e.join('\n') : 'posts clean');
