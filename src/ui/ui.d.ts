// Types of Wingbeat UI: import { mount, update } from 'wingbeat/ui'

/** What mount() gives. It speaks to the element that the box has now, also after it was made again. */
export interface UiElement {
    /** Shows what is true now, after a change that the browser does not announce. The same as update(box). */
    update(): void;
}

/** The event ui:run of a Copy button, before its job. preventDefault() stops it. */
export interface UiRun {
    /** What will be copied; it may be replaced, also by a promise. undefined when the button has found nothing. */
    text: string | undefined | PromiseLike<string>;
    /** Waits for this instead of copying; several promises are waited for together. */
    wait(job: PromiseLike<unknown>): void;
}

/** The events of a Copy button. They bubble, so document and window hear them too. */
export interface UiEvents {
    'ui:run': CustomEvent<UiRun>;
    /** detail: what the job gave; an array when it came through wait(). */
    'ui:done': CustomEvent<unknown>;
    /** detail: the error. */
    'ui:fail': CustomEvent<unknown>;
}

declare global {
    interface GlobalEventHandlersEventMap extends UiEvents {}
    /** What document.querySelector('#save') gives. */
    interface ElementEventMap extends UiEvents {}
}

/** What does not fit into an attribute. */
export interface UiOptions {
    [name: string]: unknown;
}

/**
 * Makes an element out of a box with data-ui, or makes it again with other options. Boxes on the page are found without it. Gives undefined, and one
 * warning in the console, when it cannot be made; a box in a shadow root or in another document cannot.
 */
export function mount(box: Element, options?: UiOptions): Promise<UiElement | undefined>;

/** After a change that the browser does not announce: input.value or input.checked set by a script, new data-* on the box. */
export function update(box: Element): void;
