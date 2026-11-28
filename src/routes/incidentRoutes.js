import { Router } from "express";
import {
  createIncident,
  deleteIncident,
  getIncident,
  getIncidents,
  streamIncident,
  updateIncident,
  updateIncidentStatus,
} from "../controllers/incidentController.js";
import { receiveIncidentImage } from "../services/imageStorage.js";
import { authenticate, allowRoles } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);
router.get("/incidents", getIncidents);
router.post("/incidents", allowRoles("petugas"), receiveIncidentImage, createIncident);
router.get("/incidents/:id", getIncident);
router.patch("/incidents/:id/status", allowRoles("petugas"), updateIncidentStatus);
router.patch("/incidents/:id", allowRoles("petugas"), receiveIncidentImage, updateIncident);
router.delete("/incidents/:id", allowRoles("petugas"), deleteIncident);
router.get("/stream", streamIncident);

export default router;
