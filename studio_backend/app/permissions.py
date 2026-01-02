from rest_framework.permissions import BasePermission


class IsEstudioOwner(BasePermission):
    """
    Permite acesso apenas à dona do estúdio.
    """

    def has_object_permission(self, request, view, obj):
        return obj.owner == request.user

    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.tipo == "estudio"
