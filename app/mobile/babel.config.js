/**
 * `babel-preset-expo` adds the Worklets plugin (Reanimated 4), Expo Router's transforms
 * and the `'widget'` directive used by the Live Activity layout (expo-widgets).
 *
 * The workspace packages are bundled from their TypeScript sources and use `declare`
 * class fields (entities assign their props in the constructor). The preset's
 * TypeScript and Flow transforms both reject `declare` unless `allowDeclareFields` is
 * on, so TypeScript files first go through the TypeScript transform with that option;
 * it strips the declarations before the preset's own plugins visit the class.
 *
 * @param {import('@babel/core').ConfigAPI} api
 */
// Function tests (not RegExps): Metro computes its cache key without a filename.
const endsWith = (extension) => (filename) =>
    typeof filename === 'string' && filename.endsWith(extension)

const typescript = (isTSX) => [
    '@babel/plugin-transform-typescript',
    { isTSX, allowNamespaces: true, allowDeclareFields: true },
]

module.exports = function config(api) {
    api.cache(true)
    return {
        presets: ['babel-preset-expo'],
        overrides: [
            { test: endsWith('.ts'), plugins: [typescript(false)] },
            { test: endsWith('.tsx'), plugins: [typescript(true)] },
        ],
    }
}
