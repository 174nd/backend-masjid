// src/middleware/responseFormatter.ts
import { Context } from "hono";
import { type StatusCode } from "hono/utils/http-status";

interface SuccessResponse<T> {
  status: "success";
  data: T;
  message?: string;
  // Tambahkan properti pagination di sini untuk respons sukses
  pagination?: PaginationMetadata;
}

export interface ValidationError {
  field: string;
  message: string;
}

interface ErrorResponse {
  status: "error";
  message: string;
  errors?: ValidationError[] | string[] | string | null;
}

export type ApiResponse<T> = SuccessResponse<T> | ErrorResponse;

// Definisikan tipe untuk metadata pagination
export interface PaginationMetadata {
  page: number;
  limit: number;
  totalItems?: number; // Total item dari database
  totalPages?: number; // Total halaman yang bisa dihitung
}

export interface CustomResponseHelpers {
  // Tambahkan parameter 'pagination' opsional ke fungsi success
  success: <T>(data: T, message?: string, statusCode?: number, pagination?: PaginationMetadata) => Response;
  error: (message?: string, statusCode?: number) => Response;
  validationError: (errors: { field: string; message: string }[], message?: string, statusCode?: number) => Response;
}

export const getResponseHelpers = (c: Context): CustomResponseHelpers => {
  return {
    success: <T>(data: T, message: string = "Operation successful", statusCode: number = 200, pagination?: PaginationMetadata) => {
      // Buat objek respons dasar
      const responseBody: SuccessResponse<T> = {
        status: "success",
        data,
        message,
      };

      // Jika ada data pagination, tambahkan ke responseBody
      if (pagination) {
        responseBody.pagination = pagination;
      }

      c.status(statusCode as StatusCode);
      return c.json(responseBody);
    },

    error: (message: string = "An error occurred", statusCode: number = 500) => {
      const responseBody: ErrorResponse = {
        status: "error",
        message,
      };
      c.status(statusCode as StatusCode);
      return c.json(responseBody);
    },

    validationError: (errors: { field: string; message: string }[], message: string = "Validation failed", statusCode: number = 400) => {
      const responseBody: ErrorResponse = {
        status: "error",
        message,
        errors,
      };
      c.status(statusCode as StatusCode);
      return c.json(responseBody);
    },
  };
};