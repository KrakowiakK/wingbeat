/*
 * Removes comments and unneeded spaces from the engine, and three more things that mean nothing: a line end after a block, a semicolon before the } of a
 * block, and the brackets of (x) =>. This is not a minifier: the code is split into parts (a string, a word, a character…) and every other part, names
 * included, stays byte for byte. Code in which anything is unclear is returned unchanged, and a } or a ; of which it is not certain what it ends stays
 * as it is. tests/slim.test.mjs compares the programs before and after with a parser.
 */

/** Spaces and comments before a part. U+2028 and U+2029 also end a // comment, and such code is already unclear. */
const GAP = /(?:[ \t\n\r\f\v]|\/\/[^\n\r\u2028\u2029]*|\/\*[^*]*(?:\*(?!\/)[^*]*)*\*\/)*/y;
/** The line with a kernel, a string, a number, a word or a character. Whatever is missing here (an HTML comment, a non-ASCII letter outside a string) is unclear. */
const PART = /export const KERNEL = '[^']*';|'(?:[^'\\\n\r]|\\(?:\r\n|[^]))*'|"(?:[^"\\\n\r]|\\(?:\r\n|[^]))*"|\.?\d\w*\.?\w*|#?[\w$]+|\.{3}|=>|\+\+|--(?!>)|-(?!->)|<(?!!--)|[\][(){}.,;:?=&|!~^%*/+>]/y;
/** A piece of a template: from ` or } to ` or ${. */
const TEMPLATE = /[`}](?:[^`\\$]|\\[^]|\$(?!\{))*(?:`|\$\{)/y;
const REGEX = /\/(?:[^/\\[\n\r]|\\[^\n\r]|\[(?:[^\]\\\n\r]|\\[^\n\r])*\])+\/\w*/y;
/** Something always follows these parts: a line end does not stand for a semicolon, and a slash starts a regular expression. */
const OPEN = /^(?:\.{3}|=>|[[({;,:?=&|!~^%*/+<>.-])$|\$\{$/;
/** After these words a slash starts a regular expression too. */
const VERBS = new Set(['return', 'typeof', 'case', 'default', 'do', 'else', 'extends', 'in', 'instanceof', 'new', 'void', 'delete', 'throw']);
/** These parts start nothing, so a line end before them does not stand for a semicolon either. */
const FOLLOWS = /^(?:[\])},;:?=&|^%<>]|\.$)/;
/** Parts that would stick together into something else without a space. */
const GLUED = /(?:[\w$]|^\/.+|\d\.)\n[\w$]|\+\n\+|-\n[->]|\/\n\/|<\n!|!\n--|\d\n\./;
const PAIRS = { '(': ')', '[': ']', '{': '}' };
/** What a { opens. Two words each, so that no name in the code can be taken for one: a statement or a method; the body of a function that is a value; a class. */
const [STATEMENT, VALUE, CLASS] = ['a statement', 'a value', 'a class'];
/** After these a { opens a statement; a round bracket is written together with the word before it. */
const BLOCK = /^(?:else|do|try|finally|catch|(?:if|for|while|with|switch|catch)\()$/;
/** A semicolon after these is, or may be, an empty statement, and such a one stays. */
const EMPTY = /^(?:|else|do|[:;{]|a statement|a class|(?:if|for|while|with)\()$/;

const take = (pattern, code, at) => { pattern.lastIndex = at; return pattern.exec(code)?.[0] ?? null; };
/** The brackets of (x) => at the end of the code; of (x, y), ({ x }) and () they stay. */
const unwrap = (code) => {
    const at = code.lastIndexOf('(');
    const name = code.slice(at + 1, -1);
    return /^[\w$]+$/.test(name) ? `${code.slice(0, at)}${/[\w$]/.test(code.slice(at - 1, at)) ? ' ' : ''}${name}` : code;
};

/** Null when something cannot be recognised for certain. */
function slimParts(code) {
    let out = '';
    let last = '';
    let ended = ''; // the last part, and instead of a bracket that closes what it was: of ) the word before its pair, as in "if(", of } one of the three above
    let begins = true; // a statement begins here for certain
    let named = ''; // between the word function and its ( : whether it is a STATEMENT or a VALUE
    let heading = { depth: -1, plain: true }; // between the word class and its { : how many brackets are open there, and whether there have been only names
    let spare = false; // the semicolon that has just been written is not needed when } follows
    const open = []; // open brackets, { mark, kind }: a round one together with the word before it, and what it opens, as far as that is certain
    let divides = false; // whether a slash after the last part divides; null: not known
    for (let i = 0; ;) {
        const gap = take(GAP, code, i);
        i += gap.length;
        if (i === code.length) return open.length ? null : out;
        const newline = /[\n\r\u2028\u2029]/.test(gap);
        const slash = code[i] === '/';
        // At the start of a line a slash may also be a new statement (after break, debugger, let a).
        if (slash && (divides === null || (divides && newline))) return null;
        const part = take(code[i] === '`' || (code[i] === '}' && open.at(-1)?.mark === '${') ? TEMPLATE : slash && !divides ? REGEX : PART, code, i);
        if (part === null) return null;

        if (gap && last) {
            if (newline && (part.startsWith('export const KERNEL ') || (ended !== STATEMENT && !OPEN.test(last) && !FOLLOWS.test(part)))) out += '\n';
            else if (GLUED.test(`${last}\n${part}`)) out += ' ';
        }
        if (part === '}' && spare) out = out.slice(0, -1);
        if (part === '=>' && last === ')') out = unwrap(out);
        out += part;

        const closed = ')]}'.includes(part[0]) ? open.pop() ?? { mark: '' } : null;
        if (closed && PAIRS[closed.mark.at(-1)] !== part[0]) return null;
        const around = open.at(-1);
        spare = part === ';' && !!around?.kind && !EMPTY.test(ended);
        let kind = '';
        if (part === '(') [kind, named] = [named, ''];
        else if (part === '{') {
            if (heading.depth === open.length) [kind, heading] = [heading.plain ? CLASS : '', { depth: -1 }];
            else if (begins || BLOCK.test(ended)) kind = STATEMENT;
            else if (last === ')') kind = ended === STATEMENT || (ended !== VALUE && around?.kind === CLASS) ? STATEMENT : VALUE;
            else if (last === '=>') kind = VALUE;
        }
        if (part === 'function') named = begins ? STATEMENT : VALUE;
        if (part === 'class' && last !== '.') heading = { depth: open.length, plain: true };
        else if (!/^[\w$.]/.test(part)) heading.plain = false;
        if ('([{'.includes(part.at(-1))) open.push({ mark: part === '(' ? `${last}(` : part.slice(-2), kind });
        begins = part === '{' ? !!kind : part === '}' ? closed.kind === STATEMENT : part.endsWith(';') ? !around?.mark.endsWith('(') : begins && ['export', 'default', 'async'].includes(part);
        last = last === '.' ? `.${part}` : part; // after a dot a keyword is an ordinary name
        ended = part === ')' ? closed.kind || closed.mark : part === '}' ? closed.kind || part : last;
        if (part === '++' || part === '--') divides = newline ? false : divides; // before an expression or after it
        else if (part === '}' || closed?.mark === 'await(' || ['await', 'yield', 'of'].includes(last)) divides = null;
        else if (part === ')') divides = !['if(', 'while(', 'for(', 'with('].includes(closed.mark);
        else divides = !part.endsWith(';') && !OPEN.test(part) && !VERBS.has(last);
        i += part.length;
    }
}

export const slim = code => slimParts(code) ?? code;

/**
 * In CSS spaces can mean something, so only whole lines go (comments, empty ones), and at the edges of a line what never means anything: the indent, the
 * line end after { } ; and a comma, the semicolon before }, the space before { and after the name of a property. None of this can be a part of a string
 * or of a name, except after a \, and then the edges stay too.
 */
export const slimCss = (code) => {
    const lines = code.replace(/(?<![^\n])[ \t]*(?:(?:\/\*[^*]*(?:\*(?!\/)[^*]*)*\*\/[ \t]*)?\n|(?=\S))/g, '');
    return /\\[\s{};,]/.test(lines) ? lines : lines.replace(/;(?=\n\})| (?=\{\n)|(?<=^[\w-]+:) (?=[^\s;])|(?<=[{};,])\n/gm, '');
};
