import js from '@eslint/js'
import ts from 'typescript-eslint'
import vue from 'eslint-plugin-vue'
export default [
  {
    files: ['**/*.{ts,vue,mjs,js}'],
    rules: {
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
      'no-async-promise-executor': 'error',
      'no-constant-binary-expression': 'error',
      'no-fallthrough': 'error',
      'no-dupe-else-if': 'error',
      'no-self-assign': 'error',
    },
  },
  { files: ['**/*.ts'], languageOptions: { parser: ts.parser } },
  ...vue.configs['flat/base'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: ts.parser } },
    rules: {
      'vue/valid-v-for': 'error',
      'vue/valid-v-model': 'error',
      'vue/no-dupe-keys': 'error',
      'vue/no-mutating-props': 'error',
      'vue/require-v-for-key': 'error',
    },
  },
  {
    files: [
      'src/playbackQueue.ts',
      'src/useMusicPlayer.ts',
      'src/musicPlaybackApi.ts',
      'src/useMediaSession.ts',
      'src/usePlaybackPreferences.ts',
      'src/use*Editor.ts',
      'src/useMusicAdminStatus.ts',
      'src/useMusicLibrary.ts',
      'src/musicLibraryApi.ts',
      'e2e/**/*.ts',
      'playwright.config.ts',
    ],
    plugins: { '@typescript-eslint': ts.plugin },
    rules: {
      ...js.configs.recommended.rules,
      ...ts.configs.recommended.at(-1).rules,
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
  },
]
