// Slimming removes comments, unneeded spaces and what means nothing. Every other part of the code and the WASM kernels stay byte for byte, and the meaning
// does not change: node tests/slim.test.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { slim, slimCss } from '../tools/slim.mjs';

test('comments and spaces disappear', () => {
    const code = [
        '/*', ' * A header * with a star', ' */', "import { a, b as c } from './x.js'; // after code", '', '    // its own line', "    const url = 'http://x/*'; /* also after code */",
        '    /** a description */', '    if (a) return url', '        .length;', '    else c(a /* inside */, "it\'s // a string");',
    ].join('\n');
    assert.equal(slim(code), "import{a,b as c}from'./x.js';const url='http://x/*';if(a)return url.length;else c(a,\"it's // a string\");");
});

const MEANINGS = {
    'a line end instead of a semicolon': ['a = b\n(c)\n++d\nreturn\nx', 'a=b\n(c)\n++d\nreturn\nx'],
    'a line end inside a comment': ['return /*\n*/ x', 'return\nx'],
    'a statement that goes on in the next line': ['a = b\n    ? c\n    : d\n    && e', 'a=b?c:d&&e'],
    'class fields': ["class A {\n  a\n  *b() {}\n  static c\n  ['d'] = 1\n}", "class A{a\n*b(){}static c\n['d']=1}"],
    // Before the last function there is no semicolon, so it could be a value.
    'a line end after a statement': ['if (a) {\n  b()\n}\nc;\nfunction d() {\n}\n(e)\ntry { f } catch {\n}\ng;\n{ h }\ni\nfunction j() {}\nk', 'if(a){b()}c;function d(){}(e)\ntry{f}catch{}g;{h}i\nfunction j(){}\nk'],
    'a line end after a value': ['a = {}\nb = function () {}\nc = () => {}\nd = class {}\ne = class extends f({}) {}\ng', 'a={}\nb=function(){}\nc=()=>{}\nd=class{}\ne=class extends f({}){}\ng'],
    'a line end after a method and after a field': ['class A {\n  a() {\n  }\n  b = function () {}\n  c = () => {}\n  static { }\n  d() {}\n}\ne', 'class A{a(){}b=function(){}\nc=()=>{}\nstatic{}\nd(){}}\ne'],
    'a name that the script uses for itself': ['a = block\nb; c = statement\nd', 'a=block\nb;c=statement\nd'],
    'a semicolon before a brace': ['const a = () => { b = {}; c(); }; class D { e = 1; f() { return; } }', 'const a=()=>{b={};c()};class D{e=1;f(){return}}'],
    'a semicolon that is a statement': ['{ for (; a;); } { while (b); } { if (c) d; else; } { ; } { e: ; } { do f; while (g); } { {} ; }', '{for(;a;);}{while(b);}{if(c)d;else;}{;}{e:;}{do f;while(g);}{{};}'],
    'the brackets of one argument': ['(a) => async (b) => ({ c }) => (d, e) => (...f) => (g = 1) => () => a(b)', 'a=>async b=>({c})=>(d,e)=>(...f)=>(g=1)=>()=>a(b)'],
    'the brackets of one argument after a word': ['for (const a of b) c = a ? (d) => e : function* () { yield (f) => g; }', 'for(const a of b)c=a?d=>e:function*(){yield f=>g}'],
    'characters that would stick together': ['a + +b - -c + ++d - --e; f-- > g; h < !--i; j<! --k', 'a+ +b- -c+ ++d- --e;f-- >g;h< !--i;j<! --k'],
    'a dot after a number': ['1 .x; 1.5.y; z\n.5', '1 .x;1.5.y;z\n.5'],
    'an expression or a division': ['a = /[/"]\\/ /g / 2 / b[1] / c(d) / 3', 'a=/[/"]\\/ /g/2/b[1]/c(d)/3'],
    'an expression after a division and after a word': ['a / / b/.c; return / d/ in e', 'a/ / b/.c;return/ d/ in e'],
    'an expression after a condition': ["if (a) / '/.test(b); c.if(d) / 2 / e", "if(a)/ '/.test(b);c.if(d)/2/e"],
    'an expression after ++ and a division after ++': ["++/ '/.a; b++ / 2 / c\n--/ '/.d", "++/ '/.a;b++/2/c\n--/ '/.d"],
    'an expression after extends': ["class A extends / '/.b {}", "class A extends/ '/.b{}"],
    'an expression after a kernel': ["export const KERNEL = 'a';\n/ a/ . b", "export const KERNEL = 'a';\n/ a/.b"],
    'a name like a keyword': ['a.return / 2 / b; ({ in: / "/ })', 'a.return/2/b;({in:/ "/})'],
    'a template in a template': ['`  a ${ { b: `  c // ${ d }  ` } . b }  /* e */  \\` ${ f }` + g', '`  a ${{b:`  c // ${d}  `}.b}  /* e */  \\` ${f}`+g'],
    'a template of a few lines': ['a = `\n    // b\n    ${ c }\n`;\n    d', 'a=`\n    // b\n    ${c}\n`;d'],
    'a string carried over to a new line': ["a = 'b\\\n    // c'  ;", "a='b\\\n    // c';"],
};
for (const [name, [code, expected]] of Object.entries(MEANINGS)) test(`the meaning stays: ${name}`, () => assert.equal(slim(code), expected));

const RIDDLES = {
    'a slash after a brace': 'a = {} / 2',
    'a slash after a word that can be a name': 'of / 2',
    'a slash at the start of a line': 'debugger\n/ a/.b',
    'an HTML comment': 'a = 1 <!-- b',
    'a non-ASCII letter outside a string': '\u00fc = 1',
    'a comment ended by U+2028': 'a // b\u2028c',
    'an unclosed string': "a = 'b",
    'a bracket without a pair': 'a = (b]',
};
for (const [name, riddle] of Object.entries(RIDDLES)) test(`unclear code stays untouched: ${name}`, () => { const code = `    // stays\n    ${riddle} // stays`; assert.equal(slim(code), code); });

/** Which of these [name, code, slimmed] are other programs when a parser reads them: Node has one inside. Null when this Node does not give it. */
function strangers(list) {
    const compare = `
        let acorn; try { acorn = require('internal/deps/acorn/acorn/dist/acorn'); } catch { process.stdout.write('null'); process.exit(); }
        const tree = (code) => JSON.stringify(acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true }), (key, value) => (key === 'start' || key === 'end' ? undefined : value));
        const same = ([, a, b]) => { let was; try { was = tree(a); } catch { return null; } try { return was === tree(b); } catch { return false; } };
        const all = JSON.parse(require('fs').readFileSync(0, 'utf8')).map(one => [one[0], same(one)]);
        process.stdout.write(JSON.stringify({ parsed: all.filter(([, ok]) => ok !== null).length, strange: all.filter(([, ok]) => ok === false).map(([name]) => name) }));`;
    return JSON.parse(execFileSync(process.execPath, ['--expose-internals', '-e', compare], { input: JSON.stringify(list), maxBuffer: 1e9 }));
}
test('a parser reads the same program before and after', (t) => {
    const src = new URL('../src/', import.meta.url);
    const files = readdirSync(src, { recursive: true }).filter(f => f.endsWith('.js')).map((f) => { const code = readFileSync(new URL(f, src), 'utf8'); return [f, code, slim(code)]; });
    assert.ok(files.length > 25);
    const found = strangers([...files, ...Object.entries(MEANINGS).map(([name, [code]]) => [name, code, slim(code)]), ['a line that means something else', 'a = b\n(c)', 'a=b;(c)']]);
    if (!found) { t.skip('no parser in this Node'); return; }
    assert.deepEqual(found.strange, ['a line that means something else']); // the last one shows that the comparison sees a difference
    assert.ok(found.parsed > files.length + 12, `only ${found.parsed} could be read`);
});

test('the line with a kernel stays untouched', () => {
    const kernel = "export const KERNEL = '\x01\r  // \r/* \t\u2028\x85  */';";
    assert.equal(slim(`a = 1; // a\n\n${kernel} // the kernel\n\nexport const b = 2;\n`), `a=1;\n${kernel}\nexport const b=2;`);
});

test('the engine keeps its kernels and loses its comments', () => {
    const src = new URL('../src/', import.meta.url);
    const line = /(?<![^\n])export const KERNEL = [^\n]*/;
    let kernels = 0;
    for (const file of readdirSync(src).filter(f => f.endsWith('.js'))) {
        const code = readFileSync(new URL(file, src), 'utf8');
        const [before, after] = [code, slim(code)].map(c => c.match(line)?.[0]);
        kernels += +!!before;
        assert.ok(before === after, `${file}: the kernel changed`);
        assert.ok(slim(`${code}; tail // goes`).endsWith(';tail'), `${file}: something is unclear, so the whole file keeps its comments`);
        assert.ok(slim(slim(code)) === slim(code), `${file}: slimming twice changes something`);
    }
    assert.equal(kernels, 10);
});

test('styles lose whole lines and the edges of lines, and nothing inside one', () => {
    assert.equal(slimCss('/* a description\n   goes on */\n.a .b > :not(.c) {\n    margin: 0 calc(1px + 2px); /* stays */\n}\n'), '.a .b > :not(.c){margin:0 calc(1px + 2px); /* stays */\n}');
    assert.equal(slimCss('@media (min-width: 9px) and (hover) {\n    .a :hover,\n    a:focus + .b {\n        --x: ;\n        content: "{ ; } a: b";\n        transition: top 1s,\n            left 1s;\n    }\n}\n'),
        '@media (min-width: 9px) and (hover){.a :hover,a:focus + .b{--x: ;content:"{ ; } a: b";transition:top 1s,left 1s}}');
    assert.equal(slimCss('.a::before {\n    content: "one {\\\n;\\\n}";\n}\n'), '.a::before {\ncontent: "one {\\\n;\\\n}";\n}\n', 'a string over several lines');
    assert.equal(slimCss('.a\\ {\n    top: 0;\n}\n'), '.a\\ {\ntop: 0;\n}\n', 'a name that ends with a space');
});
