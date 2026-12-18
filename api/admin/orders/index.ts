import {
  handleAdminOrdersCollection,
  type ApiRequest,
  type ApiResponse,
} from '../../../src/server/apiHandlers.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleAdminOrdersCollection(req, res);
}
