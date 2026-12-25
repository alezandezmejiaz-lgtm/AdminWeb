import { responderMensaje } from './reportes-calculo';

addEventListener('message', ({ data }: MessageEvent) => {
  postMessage(responderMensaje(data));
});
