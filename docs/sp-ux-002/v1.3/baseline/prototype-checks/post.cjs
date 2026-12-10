const path = require('path');
process.argv[2] = '../prototype/Main.dc.html';
delete require.cache[require.resolve('./check.cjs')];
const M = require('./check.cjs');
const main = new M.Component({});
const posts = [];
const R = () => main.renderVals();
posts.push(...R().homeFeed, ...R().popularPreviews);
main.goTab('me'); posts.push(...R().pr.posts);
main.state.myPosts = [{ id: 'nx', author: 'me', kind: 'video', time: 'Just now', views: 0, likes: 0, comments: 0, reposts: 0, tags: [], caption: 'hi', dur: '0:42' }];
posts.push(main.mkPost('nx'), main.mkPost('p12'));
delete require.cache[require.resolve('./check.cjs')];
process.argv[2] = '../prototype/Post.dc.html';
const P = require('./check.cjs');
let errs = [];
for (const v of ['full', 'preview']) {
  errs = errs.concat(P.check(new P.Component({ variant: v }).renderVals(), 'sample/' + v));
  for (const p of posts) errs = errs.concat(P.check(new P.Component({ post: p, variant: v }).renderVals(), p.id + '/' + v));
}
console.log(posts.length, 'posts checked;', errs.length ? errs.slice(0, 20).join('\n') : 'ALL CLEAN');
