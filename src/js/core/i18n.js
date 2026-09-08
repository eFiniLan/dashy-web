// --- i18n: client-side string translation ---
//
// Dashy's UI strings are translated server-side: serverd builds a
// {english: translated} map for the active LanguageSetting from the
// dragonpilot translation catalog (where these JS strings are merged by
// update_translations.py) and ships it with /api/init and /api/settings.
//
// tr('literal')      — translate at render time; the literal is what the
//                      translation scanner (xgettext --keyword=tr) extracts.
// tr_noop('literal') — mark a literal for extraction without translating it
//                      now (for strings stored in data structures at load
//                      time); translate the stored value later with tr().
//
// Both must take STRING LITERALS to be extractable. Untranslated strings
// (English, or no catalog entry) fall back to the original text.

window.__I18N__ = window.__I18N__ || {};

function tr(s) {
    return (window.__I18N__ && window.__I18N__[s]) || s;
}

function tr_noop(s) {
    return s;
}

// Replace the active translation map (called when /api/init or /api/settings
// returns a fresh catalog, including after a runtime language change).
function applyI18n(map) {
    if (map && typeof map === 'object') {
        window.__I18N__ = map;
    }
}

window.tr = tr;
window.tr_noop = tr_noop;
window.applyI18n = applyI18n;
