/*
 * Removes comments and unneeded spaces from the engine. This is not a minifier: the code is split into parts (a string, a word, a character…) and every
 * part, names included, stays byte for byte. Code in which anything is unclear is returned unchanged.
 */

/** Spaces and comments before a part. U+2028 and U+2029 also end a // comment, and such code is already unclear. */
const GAP = /(?:[ \t\n\r\f\v]|\/\/[^\n\r\u2028\u2029]*|\/\*[^*]*(?:\*(?!\/)[^*]*)*\*\/)*/y;
/** The line with a kernel, a string, a number, a word or a character. Whatever is missing here (an HTML comment, a non-ASCII letter outside a string) is unclear. */
const PART = /export const KERNEL = '[^']*';|'(?:[^'\\\n\r]|\\(?:\r\n|[^]))*'|"(?:[^"\\\n\r]|\\(?:\r\n|[^]))*"|\.?\d\w*\.?\w*|#?[\w$]+|\.{3}|\+\+|--(?!>)|-(?!->)|<(?!!--)|[\][(){}.,;:?=&|!~^%*/+>]/y;
/** A piece of a template: from ` or } to ` or ${. */
const TEMPLATE = /[`}](?:[^`\\$]|\\[^]|\$(?!\{))*(?:`|\$\{)/y;
const REGEX = /\/(?:[^/\\[\n\r]|\\[^\n\r]|\[(?:[^\]\\\n\r]|\\[^\n\r])*\])+\/\w*/y;
/** Something always follows these parts: a line end does not stand for a semicolon, and a slash starts a regular expression. */
const OPEN = /^(?:\.{3}|[[({;,:?=&|!~^%*/+<>.-])$|\$\{$/;
/** After these words a slash starts a regular expression too. */
const VERBS = new Set(['return', 'typeof', 'case', 'default', 'do', 'else', 'extends', 'in', 'instanceof', 'new', 'void', 'delete', 'throw']);
/** These parts start nothing, so a line end before them does not stand for a semicolon either. */
const FOLLOWS = /^(?:[\])},;:?=&|^%<>]|\.$)/;
/** Parts that would stick together into something else without a space. */
const GLUED = /(?:[\w$]|^\/.+|\d\.)\n[\w$]|\+\n\+|-\n[->]|\/\n\/|<\n!|!\n--|\d\n\./;
const PAIRS = { '(': ')', '[': ']', '{': '}' };

const take = (pattern, code, at) => { pattern.lastIndex = at; return pattern.exec(code)?.[0] ?? null; };

/** Null when something cannot be recognised for certain. */
function slimParts(code) {
    let out = '';
    let last = '';
    const open = []; // open brackets, a round one together with the word before it
    let divides = false; // whether a slash after the last part divides; null: not known
    for (let i = 0; ;) {
        const gap = take(GAP, code, i);
        i += gap.length;
        if (i === code.length) return open.length ? null : out;
        const newline = /[\n\r\u2028\u2029]/.test(gap);
        const slash = code[i] === '/';
        // At the start of a line a slash may also be a new statement (after break, debugger, let a).
        if (slash && (divides === null || (divides && newline))) return null;
        const part = take(code[i] === '`' || (code[i] === '}' && open.at(-1) === '${') ? TEMPLATE : slash && !divides ? REGEX : PART, code, i);
        if (part === null) return null;

        if (gap && last) {
            if (newline && (part.startsWith('export const KERNEL ') || (!OPEN.test(last) && !FOLLOWS.test(part)))) out += '\n';
            else if (GLUED.test(`${last}\n${part}`)) out += ' ';
        }
        out += part;

        const closed = ')]}'.includes(part[0]) ? open.pop() ?? '' : null;
        if (closed !== null && PAIRS[closed.at(-1)] !== part[0]) return null;
        if ('([{'.includes(part.at(-1))) open.push(part === '(' ? `${last}(` : part.slice(-2));
        last = last === '.' ? `.${part}` : part; // after a dot a keyword is an ordinary name
        if (part === '++' || part === '--') divides = newline ? false : divides; // before an expression or after it
        else if (part === '}' || closed === 'await(' || ['await', 'yield', 'of'].includes(last)) divides = null;
        else if (part === ')') divides = !['if(', 'while(', 'for(', 'with('].includes(closed);
        else divides = !part.endsWith(';') && !OPEN.test(part) && !VERBS.has(last);
        i += part.length;
    }
}

export const slim = code => slimParts(code) ?? code;

/** In CSS spaces can mean something, so only whole lines go: comments, empty lines and indents. */
export const slimCss = code => code.replace(/(?<![^\n])[ \t]*(?:(?:\/\*[^*]*(?:\*(?!\/)[^*]*)*\*\/[ \t]*)?\n|(?=\S))/g, '');
