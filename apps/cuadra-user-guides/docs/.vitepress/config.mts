import { defineConfig } from 'vitepress';

export default defineConfig({
  lang: 'es-PA',
  title: 'CuadraERP — Guías',
  description: 'Guías de usuario de CuadraERP (también son el corpus del asistente IA)',
  themeConfig: {
    nav: [{ text: 'Inicio', link: '/' }],
    sidebar: [
      { text: 'Por perfil', items: [
        { text: 'Dueño / Gerente', link: '/perfiles/dueno' },
        { text: 'Contador', link: '/perfiles/contador' },
        { text: 'Ventas / Caja', link: '/perfiles/ventas' },
        { text: 'TI / Administrador', link: '/perfiles/ti' },
      ] },
      { text: 'Módulos', items: [
        { text: 'Terceros', link: '/modulos/terceros' },
        { text: 'Productos', link: '/modulos/productos' },
        { text: 'Inventario', link: '/modulos/inventario' },
        { text: 'Ventas y facturación', link: '/modulos/ventas' },
        { text: 'Contabilidad', link: '/modulos/contabilidad' },
        { text: 'Reportes', link: '/modulos/reportes' },
        { text: 'Asistente IA', link: '/modulos/asistente' },
        { text: 'API e integraciones', link: '/modulos/api' },
      ] },
    ],
  },
});
