// Keep Node's native import callback in source and bundled toolchains.
module.exports = (url) => import(url);
