Interactive API docs: start the backend and open http://localhost:5000/api/docs . Responses: `{success:true,data}` or `{success:false,error,details?}`.

**Postman:** import `smart-waste.postman_collection.json` (generated from `backend/src/routes/index.js`, one request per endpoint, example bodies filled in).
Run *auth → POST /auth/login* first; the access and refresh tokens are saved to collection variables automatically. Set `binId`, `vehicleId`, `employeeId`, `id` as you create records.
For `/iot/sensor-data` put the one-time device key in `deviceKey`.
