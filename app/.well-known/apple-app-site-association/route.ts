export function GET() {
  return Response.json({
    applinks: { details: [{
      appIDs: ["8A5JNUBRPP.it.paradisebeauty.myparadise"],
      components: [{ "/": "/reimposta-password" }],
    }] },
  });
}
