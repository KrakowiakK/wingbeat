// Types of Wingbeat UI: import { mount, update } from 'wingbeat/ui'

/** What mount() gives: the element made out of a box. */
export interface UiElement {
    /** Shows what is true now, after a change that the browser does not announce. The same as update(box). */
    update(): void;
}

/** What does not fit into an attribute. */
export interface UiOptions {
    [name: string]: unknown;
}

/** Makes an element out of a box with data-ui, or makes it again with other options. Boxes on the page are found without it. */
export function mount(box: HTMLElement, options?: UiOptions): Promise<UiElement | undefined>;

/** After a change that the browser does not announce: input.value or input.checked set by a script, new data-* on the box. */
export function update(box: HTMLElement): void;
