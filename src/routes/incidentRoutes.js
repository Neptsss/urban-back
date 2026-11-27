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

const router = Router();
router.get("/incidents", getIncidents);
router.post("/incidents", receiveIncidentImage, createIncident);
router.get("/incidents/:id", getIncident);
router.patch("/incidents/:id/status", updateIncidentStatus);
router.patch("/incidents/:id", receiveIncidentImage, updateIncident);
router.delete("/incidents/:id", deleteIncident);
router.get("/stream", streamIncident);

export default router;
