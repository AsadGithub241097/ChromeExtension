import mongoose from "mongoose";
import { StoredFileModel } from "../models/stored-file.model.js";
import type { UserDocument } from "../models/user.model.js";
import { UserModel } from "../models/user.model.js";

export class UserRepository {
  findByEmail(email: string) {
    return UserModel.findOne({ email: email.toLowerCase() });
  }

  findById(id: string) {
    return UserModel.findById(id);
  }

  findByGoogleId(googleId: string) {
    return UserModel.findOne({ googleId });
  }

  async create(data: Partial<UserDocument>) {
    return UserModel.create(data);
  }
}

export class StoredFileRepository {
  create(data: {
    userId: string;
    originalName: string;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
  }) {
    return StoredFileModel.create(data);
  }

  findByIdAndUser(id: string, userId: string) {
    return StoredFileModel.findOne({ _id: id, userId });
  }

  findManyByIdsAndUser(ids: string[], userId: string) {
    const objectIds = ids.map((id) => new mongoose.Types.ObjectId(id));
    return StoredFileModel.find({ _id: { $in: objectIds }, userId });
  }

  listByUser(userId: string, limit = 50) {
    return StoredFileModel.find({ userId }).sort({ createdAt: -1 }).limit(limit).lean();
  }
}
