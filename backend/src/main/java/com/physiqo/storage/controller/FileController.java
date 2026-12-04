package com.physiqo.storage.controller;

import com.physiqo.common.security.CurrentUser;
import com.physiqo.common.security.UserPrincipal;
import com.physiqo.storage.dto.FileResponseDto;
import com.physiqo.storage.service.StorageService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.UUID;
import java.util.concurrent.TimeUnit;

@RestController
@RequestMapping("/api/v1/files")
@RequiredArgsConstructor
public class FileController {

    private final StorageService storageService;

    @PostMapping("/upload")
    public ResponseEntity<FileResponseDto> uploadFile(
            @CurrentUser UserPrincipal currentUser,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "category", defaultValue = "GENERAL") String category) {
        FileResponseDto response = storageService.uploadFile(currentUser.getId(), file, category);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @GetMapping("/{id}/content")
    public ResponseEntity<byte[]> getFileContent(
            @CurrentUser UserPrincipal currentUser,
            @PathVariable UUID id) {
        StorageService.FileContent content = storageService.getFileContent(id, currentUser.getId());
        MediaType mediaType = MediaType.APPLICATION_OCTET_STREAM;
        try {
            mediaType = MediaType.parseMediaType(content.contentType());
        } catch (IllegalArgumentException ignored) {
        }

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(mediaType);
        headers.setContentDisposition(ContentDisposition.inline().filename(content.originalFilename()).build());
        headers.setCacheControl(CacheControl.maxAge(5, TimeUnit.MINUTES).cachePrivate());
        return new ResponseEntity<>(content.bytes(), headers, HttpStatus.OK);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteFile(
            @CurrentUser UserPrincipal currentUser,
            @PathVariable UUID id) {
        storageService.deleteFile(id, currentUser.getId());
        return ResponseEntity.noContent().build();
    }
}
