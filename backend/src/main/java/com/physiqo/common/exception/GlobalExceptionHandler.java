package com.physiqo.common.exception;

import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.time.Instant;
import java.util.List;
import java.util.NoSuchElementException;

/**
 * Global exception handler — the single point where exceptions become
 * the canonical {@link ErrorResponse} JSON shape.
 */
@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ErrorResponse> handleApiException(
            ApiException ex, HttpServletRequest request) {

        log.warn("ApiException: {} — {}", ex.getErrorCode(), ex.getMessage());

        return ResponseEntity
                .status(ex.getErrorCode().httpStatus())
                .body(toResponse(ex, request));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex, HttpServletRequest request) {

        log.warn("Validation error on {}: {}", request.getRequestURI(), ex.getMessage());

        List<ErrorResponse.Detail> details = ex.getBindingResult()
                .getFieldErrors()
                .stream()
                .map(fe -> ErrorResponse.Detail.of(
                        fe.getField(),
                        fe.getDefaultMessage() != null ? fe.getDefaultMessage() : "invalid value"))
                .toList();

        return buildResponse(422, ErrorCode.VALIDATION_ERROR.name(), "Validation failed", details, request);
    }

    @ExceptionHandler({
            HttpMessageNotReadableException.class,
            MissingServletRequestParameterException.class,
            MissingServletRequestPartException.class,
            MethodArgumentTypeMismatchException.class
    })
    public ResponseEntity<ErrorResponse> handleBadRequest(Exception ex, HttpServletRequest request) {
        log.warn("Bad request on {}: {}", request.getRequestURI(), ex.getMessage());
        return buildResponse(400, ErrorCode.VALIDATION_ERROR.name(), "Invalid request payload or parameters", null, request);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ErrorResponse> handleMaxUploadSize(MaxUploadSizeExceededException ex, HttpServletRequest request) {
        log.warn("Upload size exceeded on {}: {}", request.getRequestURI(), ex.getMessage());
        return buildResponse(413, ErrorCode.STORAGE_FILE_TOO_LARGE.name(), "Uploaded file exceeds maximum allowed size", null, request);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorResponse> handleAccessDenied(AccessDeniedException ex, HttpServletRequest request) {
        log.warn("Access denied on {}: {}", request.getRequestURI(), ex.getMessage());
        return buildResponse(403, ErrorCode.FORBIDDEN.name(), "You do not have permission to perform this action", null, request);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> handleDataIntegrity(DataIntegrityViolationException ex, HttpServletRequest request) {
        log.warn("Data integrity violation on {}: {}", request.getRequestURI(), ex.getMostSpecificCause().getMessage());
        return buildResponse(409, ErrorCode.BUSINESS_RULE_VIOLATION.name(), "Operation conflicts with existing data constraints", null, request);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ErrorResponse> handleNoResourceFound(
            NoResourceFoundException ex, HttpServletRequest request) {
        log.warn("No resource found: {}", request.getRequestURI());
        return buildResponse(404, "NOT_FOUND", "Resource not found", null, request);
    }

    @ExceptionHandler(NoSuchElementException.class)
    public ResponseEntity<ErrorResponse> handleNoSuchElement(
            NoSuchElementException ex, HttpServletRequest request) {
        log.warn("No element found: {}", request.getRequestURI());
        return buildResponse(404, "NOT_FOUND", "Resource not found", null, request);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleUnexpectedException(
            Exception ex, HttpServletRequest request) {

        log.error("Unexpected exception on {}: {}", request.getRequestURI(), ex.getMessage(), ex);
        return buildResponse(500, ErrorCode.INTERNAL_ERROR.name(), "An unexpected error occurred", null, request);
    }

    private ResponseEntity<ErrorResponse> buildResponse(
            int status, String error, String message, List<ErrorResponse.Detail> details, HttpServletRequest request) {
        ErrorResponse response = ErrorResponse.builder()
                .status(status)
                .error(error)
                .message(message)
                .details(details)
                .timestamp(Instant.now())
                .path(request.getRequestURI())
                .build();
        return ResponseEntity.status(status).body(response);
    }

    private ErrorResponse toResponse(ApiException ex, HttpServletRequest request) {
        return ErrorResponse.builder()
                .status(ex.getErrorCode().httpStatus())
                .error(ex.getErrorCode().name())
                .message(ex.getMessage())
                .details(ex.getDetails())
                .timestamp(Instant.now())
                .path(request.getRequestURI())
                .build();
    }
}
