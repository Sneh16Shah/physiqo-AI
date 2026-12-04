package com.physiqo.notification.service;

import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.notification.entity.Notification;
import com.physiqo.notification.repository.NotificationRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class NotificationService {

    private final NotificationRepository notificationRepository;

    @Transactional
    public Notification create(Notification notification) {
        return notificationRepository.save(notification);
    }

    @Transactional(readOnly = true)
    public List<Notification> getUserNotifications(UUID userId, Boolean unreadOnly, Integer limit) {
        List<Notification> items = Boolean.TRUE.equals(unreadOnly)
                ? notificationRepository.findByUserIdAndIsReadFalseOrderByCreatedAtDesc(userId)
                : notificationRepository.findByUserIdOrderByCreatedAtDesc(userId);

        if (limit != null && limit > 0 && items.size() > limit) {
            return items.subList(0, limit);
        }
        return items;
    }

    @Transactional
    public void markAsRead(UUID id, UUID userId) {
        Notification n = notificationRepository.findById(id)
                .filter(notif -> userId.equals(notif.getUserId()))
                .orElseThrow(() -> new ResourceNotFoundException(
                        ErrorCode.NOT_FOUND_NOTIFICATION, "Notification not found: " + id));
        n.setIsRead(true);
        notificationRepository.save(n);
    }

    @Transactional
    public void markAllAsRead(UUID userId) {
        List<Notification> notifs = notificationRepository.findByUserIdAndIsReadFalseOrderByCreatedAtDesc(userId);
        notifs.forEach(n -> n.setIsRead(true));
        notificationRepository.saveAll(notifs);
    }
}
