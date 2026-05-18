import mongoose, { Schema, type InferSchemaType } from "mongoose";

const storedFileSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    originalName: { type: String, required: true },
    storageKey: { type: String, required: true, unique: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
  },
  { timestamps: true },
);

export type StoredFileDocument = InferSchemaType<typeof storedFileSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const StoredFileModel = mongoose.model("StoredFile", storedFileSchema);
