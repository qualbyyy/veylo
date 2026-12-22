let dispatchPromise: Promise<
  (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>
> | null = null;

async function getDispatch() {
  if (!dispatchPromise) {
    dispatchPromise = import('../../src/mcp/bridgeDispatch').then(
      (mod) => mod.dispatchMcpMethod
    );
  }
  return dispatchPromise;
}

export async function callHeadlessRpc(
  method: string,
  params: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const dispatch = await getDispatch();
  return dispatch(method, params);
}
