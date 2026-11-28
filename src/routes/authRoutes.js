import { Router } from "express";
import { createUserAccount, currentUser, loginUser, registerUser } from "../controllers/authController.js";
import { authenticate, allowRoles } from "../middleware/auth.js";

const router = Router();
router.post("/login", loginUser);
router.post("/register", registerUser);
router.get("/me", authenticate, currentUser);
router.post("/users", authenticate, allowRoles("petugas"), createUserAccount);
export default router;
