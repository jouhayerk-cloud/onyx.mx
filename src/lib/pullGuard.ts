// Whether a touch may start a pull-to-refresh. The page's scroller differs per screen (.app-content in the app,
// #tagview on the public tag page, sheets elsewhere), so every ancestor of the touched element has to be at the top.
export function canStartPull(target: any): boolean {
    for (let el = target; el; el = el.parentElement) {
        // A pull inside a dialog or the photo lightbox pans or scrolls it; reloading would throw it away.
        if (el.scrollTop > 0 || el.getAttribute?.('aria-modal') === 'true') return false;
    }
    return true;
}
