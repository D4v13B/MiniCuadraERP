import { defineConfig } from 'vitest/config';

// Configuración de pruebas separada: vitest trae su propia versión de Vite y sus
// tipos de plugin no son compatibles con los de vite.config.ts. esbuild compila JSX
// con el runtime automático, así que no se necesita el plugin de React.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
