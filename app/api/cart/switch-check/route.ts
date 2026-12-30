/** Demo only. Live carts detect a restaurant switch in POST /api/cart. */
export async function GET() {
  return Response.json({
    willClearCart: false,
    currentRestaurantName: "",
    currentItemCount: 0,
    currentTotal: 0,
  });
}
