import {handleApi} from './api';
import type {Env} from './env';
import {Lobby} from './lobby';

export {Lobby};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/ws') {
      const stub = env.LOBBY.get(env.LOBBY.idFromName('global'));
      return stub.fetch(request);
    }

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (e) {
        console.error('api error', e);
        return new Response(JSON.stringify({error: 'server_error'}), {
          status: 500,
          headers: {'content-type': 'application/json', 'access-control-allow-origin': '*'},
        });
      }
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
