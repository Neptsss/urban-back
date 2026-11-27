import { Router } from "express";
import { createIncident,streamIncident } from "../controllers/incidentController.js";
import { receiveIncidentImage } from "../services/imageStorage.js";
const router=Router();router.post("/incidents",receiveIncidentImage,createIncident);router.get("/stream",streamIncident);export default router;
