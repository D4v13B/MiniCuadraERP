import { createApp } from './app.js';
import { env } from './env.js';

createApp().listen(env.port, () => console.log(`bussiness-api escuchando en http://localhost:${env.port} (docs: /docs)`));
