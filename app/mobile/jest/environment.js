'use strict'

/**
 * jest-expo's React Native environment plus the workspace's `@yo/source` export
 * condition (the environment fixes its conditions in a class field, so they are
 * extended here rather than through `testEnvironmentOptions`).
 */
const path = require('node:path')

const jestExpo = path.dirname(require.resolve('jest-expo/package.json'))
const Base = require(path.join(jestExpo, 'src/preset/nativeEnvironment.js'))

class YoEnvironment extends Base {
    customExportConditions = ['@yo/source', 'require', 'react-native']
}

module.exports = YoEnvironment
module.exports.TestEnvironment = YoEnvironment
