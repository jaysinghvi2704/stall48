import {
  handleAdminUpdateMenu,
  type ApiRequest,
  type ApiResponse,
} from '../../../src/server/apiHandlers.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleAdminUpdateMenu(req, res);
}
