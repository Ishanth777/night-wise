import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nightwise/core/api/api_client.dart';
import 'package:nightwise/core/api/token_store.dart';
import 'package:nightwise/core/errors/app_failure.dart';
import 'package:nightwise/core/models/models.dart';

const oldSession = Session(
    userId: 'old',
    email: 'old@example.com',
    role: 'user',
    accessToken: 'old-access',
    refreshToken: 'old-refresh');
const newSession = Session(
    userId: 'new',
    email: 'new@example.com',
    role: 'user',
    accessToken: 'new-access',
    refreshToken: 'new-refresh');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final signInAgain in [false, true]) {
    test(
        'late refresh cannot ${signInAgain ? 'overwrite a new login' : 'restore a logged-out session'}',
        () async {
      FlutterSecureStorage.setMockInitialValues({});
      final store = TokenStore();
      await store.write(oldSession);
      final started = Completer<void>();
      final reply = Completer<void>();
      final dio = Dio()
        ..interceptors.add(InterceptorsWrapper(
          onRequest: (options, handler) => handler.reject(
              DioException(
                requestOptions: options,
                type: DioExceptionType.badResponse,
                response:
                    Response<dynamic>(requestOptions: options, statusCode: 401),
              ),
              true),
        ));
      final refresh = Dio()
        ..interceptors.add(InterceptorsWrapper(
          onRequest: (options, handler) async {
            started.complete();
            await reply.future;
            handler.resolve(Response<dynamic>(
                requestOptions: options,
                statusCode: 200,
                data: {'data': oldSession.toJson()}));
          },
        ));
      final api = ApiClient(tokenStore: store, dio: dio, refreshDio: refresh);
      final request = api.get('/me/profile');
      final assertion = expectLater(request, throwsA(isA<AppFailure>()));
      await started.future.timeout(const Duration(seconds: 5));
      await store.clear();
      if (signInAgain) await store.write(newSession);
      reply.complete();
      await assertion;
      expect((await store.read())?.userId, signInAgain ? 'new' : null);
      dio.close();
      refresh.close();
    });
  }
}
